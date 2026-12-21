import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { ajouterJours } from '@cuisine/core'
import type { Profil } from '@cuisine/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PREFS_A, PROFIL_A } from '../../../scripts/profils.ts'
import { fenetreChargement, REGLAGES_DEFAUT } from '../src/etat.ts'
import { creerGestionnaire } from '../src/http.ts'
import { baseDeTest, creerUtilisateur, depotPglite, enTantQue } from './pglite.ts'

type Role = 'anon' | 'authenticated' | 'service_role'

const migration = (nom: string) =>
  readFileSync(new URL(`../../../supabase/migrations/${nom}`, import.meta.url), 'utf8')

let db: PGlite
beforeAll(async () => {
  db = await baseDeTest()
  await db.exec('alter table auth.users disable trigger un_seul_compte')
})
afterAll(async () => {
  await db.close()
})

const reglagesPar = (extra: object = {}) => ({
  fuseau: 'Europe/Paris',
  horizonJours: 7,
  heureNotification: '07:30',
  notificationsActives: true,
  ...extra,
})

async function utilisateurAvecProfil(reglages: object = reglagesPar(), abonne = true): Promise<string> {
  const u = await creerUtilisateur(db, randomUUID())
  await db.query(`insert into public.profil (utilisateur_id, profil, preferences, reglages) values ($1, '{}', '{}', $2)`, [
    u,
    JSON.stringify(reglages),
  ])
  if (abonne)
    await db.query(`insert into public.abonnement_push (utilisateur_id, endpoint, p256dh, auth) values ($1, $2, 'p', 'a')`, [
      u,
      `https://push.exemple.test/${u}`,
    ])
  return u
}

async function en<T = unknown>(role: Role, sql: string, params: unknown[] = []): Promise<T[]> {
  return enTantQue(db, role, null, async (tx) => (await tx.query<T>(sql, params)).rows)
}

const jeton = async () =>
  (await db.query<{ s: string }>(`select decrypted_secret as s from vault.decrypted_secrets where name = 'jeton_taches'`)).rows[0]!.s

const dues = async (u: string, instant: string) =>
  (
    await en<{ utilisateur_id: string; date_locale: string }>(
      'service_role',
      `select utilisateur_id, date_locale::text from public.taches_notifications_dues($1::timestamptz)`,
      [instant],
    )
  ).some((r) => r.utilisateur_id === u)

describe('jeton', () => {
  it('créé une fois, stable au rejeu', async () => {
    const avant = await jeton()
    expect(avant).toMatch(/^[0-9a-f]{64}$/)
    await db.exec(migration('20261202100500_taches.sql'))
    const r = await db.query(`select decrypted_secret from vault.decrypted_secrets where name = 'jeton_taches'`)
    expect(r.rows).toHaveLength(1)
    expect(await jeton()).toBe(avant)
  })

  it('taches_verifier', async () => {
    const v = (j: string | null) => en<{ r: boolean }>('service_role', 'select public.taches_verifier($1) as r', [j]).then((x) => x[0]!.r)
    expect(await v(await jeton())).toBe(true)
    expect(await v('mauvais')).toBe(false)
    expect(await v('')).toBe(false)
    expect(await v(null)).toBe(false)
  })
})

describe('droits', () => {
  const U = '00000000-0000-0000-0000-000000000001'
  const appels = [
    `select public.taches_verifier('x')`,
    `select public.taches_cles_vapid()`,
    `select public.taches_enregistrer_cles_vapid('p', 'q')`,
    `select public.taches_utilisateurs()`,
    `select * from public.taches_notifications_dues(now())`,
    `select public.taches_marquer_notifie('${U}', '2026-12-07')`,
    `select public.taches_abonnements('${U}')`,
    `select public.taches_supprimer_abonnement('${U}', 'e')`,
    `select prive.appeler_fonction('nuit')`,
  ]
  it.each(['authenticated', 'anon'] as const)('refusé pour %s', async (role) => {
    for (const sql of appels) await expect(en(role, sql)).rejects.toThrow(/permission denied/)
  })
  it('service_role : fonctionne (hors VAPID, testé à part)', async () => {
    for (const sql of appels.filter((s) => !s.includes('vapid') && !s.includes('appeler') && !s.includes('p\', \'q')))
      await expect(en('service_role', sql)).resolves.toBeDefined()
  })
  it('appeler_fonction : non exécutable par service_role', async () => {
    await expect(en('service_role', `select prive.appeler_fonction('nuit')`)).rejects.toThrow(/permission denied/)
  })
  it('appeler_fonction : aucun rôle n\'a le droit d\'exécuter', async () => {
    for (const role of ['anon', 'authenticated', 'service_role'])
      expect((await db.query<{ r: boolean }>(`select has_function_privilege($1, 'prive.appeler_fonction(text)', 'execute') as r`, [role])).rows[0]!.r).toBe(false)
  })
  it('la clé publique : authenticated oui, anon non', async () => {
    await expect(en('authenticated', 'select public.cle_publique_vapid()')).resolves.toBeDefined()
    await expect(en('anon', 'select public.cle_publique_vapid()')).rejects.toThrow(/permission denied/)
    await expect(en('service_role', 'select public.cle_publique_vapid()')).rejects.toThrow(/permission denied/)
  })
})

describe('notifications dues', () => {
  it('fenêtre horaire, hiver et été', async () => {
    const u = await utilisateurAvecProfil()
    expect(await dues(u, '2026-12-07T06:32:00Z')).toBe(true)
    expect(await dues(u, '2026-12-07T06:20:00Z')).toBe(false)
    expect(await dues(u, '2026-12-07T07:29:00Z')).toBe(true)
    expect(await dues(u, '2026-12-07T07:31:00Z')).toBe(false)
    expect(await dues(u, '2026-12-07T08:31:00Z')).toBe(false)
    expect(await dues(u, '2026-07-01T05:31:00Z')).toBe(true)
  })

  it('marquer notifié : plus due ce jour, due le lendemain', async () => {
    const u = await utilisateurAvecProfil()
    const dateLocale = await en<{ d: string }>('service_role', `select date_locale::text as d from public.taches_notifications_dues('2026-12-07T06:32:00Z') where utilisateur_id = $1`, [u])
    expect(dateLocale[0]!.d).toBe('2026-12-07')
    await en('service_role', `select public.taches_marquer_notifie($1, '2026-12-07')`, [u])
    expect(await dues(u, '2026-12-07T06:32:00Z')).toBe(false)
    expect(await dues(u, '2026-12-08T06:32:00Z')).toBe(true)
  })

  it('borne basse exacte', async () => {
    const u = await utilisateurAvecProfil()
    expect(await dues(u, '2026-12-07T06:30:00Z')).toBe(true)
    expect(await dues(u, '2026-12-07T06:29:59Z')).toBe(false)
  })

  it('heure à 23:30 : due avant et après minuit, une fois', async () => {
    const u = await utilisateurAvecProfil(reglagesPar({ heureNotification: '23:30' }))
    const date = async (i: string) =>
      (await en<{ d: string }>('service_role', `select date_locale::text as d from public.taches_notifications_dues($1::timestamptz) where utilisateur_id = $2`, [i, u]))[0]?.d
    expect(await date('2026-12-07T22:35:00Z')).toBe('2026-12-07')
    expect(await date('2026-12-07T23:10:00Z')).toBe('2026-12-07')
    expect(await date('2026-12-07T23:31:00Z')).toBeUndefined()
    await en('service_role', `select public.taches_marquer_notifie($1, '2026-12-07')`, [u])
    expect(await date('2026-12-07T23:10:00Z')).toBeUndefined()
    expect(await date('2026-12-08T22:35:00Z')).toBe('2026-12-08')
  })

  it('profils invalides ignorés sans casser les autres', async () => {
    await utilisateurAvecProfil(reglagesPar({ fuseau: 'Mars/Olympus' }))
    await utilisateurAvecProfil(reglagesPar({ notificationsActives: 'oui' }))
    const bon = await utilisateurAvecProfil()
    expect(await dues(bon, '2026-12-07T06:32:00Z')).toBe(true)
  })

  it('sans abonnement ou désactivées : non due', async () => {
    const sans = await utilisateurAvecProfil(reglagesPar(), false)
    const off = await utilisateurAvecProfil(reglagesPar({ notificationsActives: false }))
    expect(await dues(sans, '2026-12-07T06:32:00Z')).toBe(false)
    expect(await dues(off, '2026-12-07T06:32:00Z')).toBe(false)
  })
})

describe('utilisateurs et abonnements', () => {
  it('liste, abonnements et suppression ciblée', async () => {
    const a = await utilisateurAvecProfil()
    const b = await utilisateurAvecProfil()
    const sans = await creerUtilisateur(db, randomUUID())
    const ids = (await en<{ taches_utilisateurs: string }>('service_role', 'select * from public.taches_utilisateurs()')).map((r) => r.taches_utilisateurs)
    expect(ids).toContain(a)
    expect(ids).not.toContain(sans)
    const abos = (await en<{ r: unknown }>('service_role', 'select public.taches_abonnements($1) as r', [a]))[0]!.r
    expect(abos).toEqual([{ endpoint: `https://push.exemple.test/${a}`, p256dh: 'p', auth: 'a' }])
    await en('service_role', 'select public.taches_supprimer_abonnement($1, $2)', [b, `https://push.exemple.test/${a}`])
    expect(await en('service_role', 'select 1 from public.abonnement_push where utilisateur_id = $1', [a])).toHaveLength(1)
    await en('service_role', 'select public.taches_supprimer_abonnement($1, $2)', [a, `https://push.exemple.test/${a}`])
    expect(await en('service_role', 'select 1 from public.abonnement_push where utilisateur_id = $1', [a])).toHaveLength(0)
  })
})

describe('clés VAPID', () => {
  it('enregistrées une seule fois', async () => {
    const cle = async () => (await en<{ r: string | null }>('authenticated', 'select public.cle_publique_vapid() as r'))[0]!.r
    expect(await cle()).toBeNull()
    expect((await en<{ r: unknown }>('service_role', 'select public.taches_cles_vapid() as r'))[0]!.r).toBeNull()
    const enr = (p: string, q: string) => en<{ r: boolean }>('service_role', 'select public.taches_enregistrer_cles_vapid($1, $2) as r', [p, q]).then((x) => x[0]!.r)
    expect(await enr('pub1', 'priv1')).toBe(true)
    expect(await enr('pub2', 'priv2')).toBe(false)
    expect(await cle()).toBe('pub1')
    expect((await en<{ r: unknown }>('service_role', 'select public.taches_cles_vapid() as r'))[0]!.r).toEqual({ publique: 'pub1', privee: 'priv1' })
  })
})

describe('appeler_fonction', () => {
  it('sans URL : null et aucun appel ; avec URL : un appel authentifié, délai de 30 s', async () => {
    expect((await db.query<{ r: unknown }>(`select prive.appeler_fonction('nuit') as r`)).rows[0]!.r).toBeNull()
    expect((await db.query('select 1 from net.appels')).rows).toHaveLength(0)
    await db.query(`select vault.create_secret('https://f.exemple.test/functions/v1/cuisine', 'url_fonction_cuisine')`)
    const id = (await db.query<{ r: string | null }>(`select prive.appeler_fonction('nuit') as r`)).rows[0]!.r
    expect(id).not.toBeNull()
    const lignes = (await db.query<{ url: string; headers: Record<string, string>; body: unknown; timeout_milliseconds: number }>(
      'select url, headers, body, timeout_milliseconds from net.appels')).rows
    expect(lignes).toHaveLength(1)
    expect(lignes[0]!.url).toBe('https://f.exemple.test/functions/v1/cuisine')
    expect(lignes[0]!.headers['x-jeton-taches']).toBe(await jeton())
    expect(lignes[0]!.headers['Content-Type']).toBe('application/json')
    expect(lignes[0]!.body).toEqual({ action: 'nuit' })
    // M-1 : la fonction peut dépasser les 5 s par défaut de pg_net (planification de la nuit, envois du matin)
    expect(lignes[0]!.timeout_milliseconds).toBe(30000)
  })
})

describe('cron', () => {
  it('trois tâches aux horaires prévus', async () => {
    await db.exec(migration('20261202100600_cron.sql'))
    const r = await db.query<{ jobname: string; schedule: string; command: string }>('select jobname, schedule, command from cron.job order by jobname')
    expect(r.rows.map((x) => [x.jobname, x.schedule])).toEqual([
      ['cuisine-matin', '*/5 * * * *'],
      ['cuisine-nuit-1', '0 20 * * *'],
      ['cuisine-nuit-2', '0 2 * * *'],
    ])
    expect(r.rows[1]!.command).toBe(`select prive.appeler_fonction('nuit')`)
    expect(r.rows[2]!.command).toBe(`select prive.appeler_fonction('nuit')`)
    expect(r.rows[0]!.command).toContain(`prive.appeler_fonction('matin')`)
    expect(r.rows[0]!.command).toContain('public.taches_notifications_dues(now())')
  })
})

describe('nuit : contrôle de la cible le lundi (PGlite, données réelles)', () => {
  const LUNDI = '2026-12-07'
  const DEBUT = ajouterJours(LUNDI, -28)
  const PROFIL_PERTE: Profil = {
    ...PROFIL_A, objectif: 'perte', cibleManuelleKcal: 2210,
    objectifPoids: { poidsViseKg: 72, rythmeKgSemaine: 0.5, poidsDepartKg: 82, dateDepart: DEBUT },
  }
  let base: PGlite
  let u = ''
  let jetonTaches = ''
  beforeAll(async () => {
    base = await baseDeTest({ donnees: true })
    u = await creerUtilisateur(base, randomUUID())
    await base.query('insert into public.profil (utilisateur_id, profil, preferences, reglages) values ($1, $2, $3, $4)', [
      u, JSON.stringify(PROFIL_PERTE), JSON.stringify(PREFS_A), JSON.stringify(REGLAGES_DEFAUT),
    ])
    // poids stable : perte trop lente, la cible baisse au contrôle
    for (const [i, p] of [80.4, 80.2, 80.3, 80.1, 80.2].entries()) {
      await base.query('insert into public.pesee (utilisateur_id, date, poids_kg) values ($1, $2, $3)', [u, ajouterJours(DEBUT, 7 * i), p])
    }
    await base.query(
      `insert into public.ajustement_cible (utilisateur_id, date, ancienne_kcal, nouvelle_kcal, raison, pente_kg_semaine, rythme_kg_semaine)
       values ($1, $2, 2760, 2210, 'depart', null, 0.5)`,
      [u, DEBUT],
    )
    jetonTaches = (await base.query<{ s: string }>(`select decrypted_secret as s from vault.decrypted_secrets where name = 'jeton_taches'`)).rows[0]!.s
  }, 60_000)
  afterAll(async () => {
    await base.close()
  })

  const nuit = async (instant: string) => {
    const h = creerGestionnaire({
      maintenant: () => new Date(instant), graine: () => 7,
      depotUtilisateur: () => { throw new Error('chemin utilisateur') },
      depotService: () => depotPglite(base, { role: 'service_role' }),
      sujetVapid: 'https://projet.exemple.test',
    })
    const r = await h(new Request('https://projet.exemple.test/functions/v1/cuisine', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-jeton-taches': jetonTaches }, body: JSON.stringify({ action: 'nuit' }),
    }))
    expect(await r.json()).toEqual({ traites: 1, erreurs: 0 })
  }
  const ajustements = async () =>
    (await base.query<{ d: string; raison: string; nouvelle: number }>(
      'select date::text as d, raison, nouvelle_kcal as nouvelle from public.ajustement_cible where utilisateur_id = $1 order by id', [u],
    )).rows.map((x) => `${x.d}:${x.raison}:${x.nouvelle}`)
  const etat = async () => {
    const { du, au } = fenetreChargement(LUNDI)
    return (await depotPglite(base, { role: 'service_role' }).chargerEtat(du, au, u))!
  }

  it('dimanche 20:00 UTC : rien ; lundi 02:00 UTC : contrôle appliqué avant l\'horizon ; lundi 20:00 UTC : rien de plus', async () => {
    await nuit('2026-12-06T20:00:00Z')
    expect(await ajustements()).toEqual([`${DEBUT}:depart:2210`])
    expect((await etat()).jours.every((j) => j.plan.cibles.cibleJourKcal === 2210)).toBe(true)

    await nuit('2026-12-07T02:00:00Z')
    expect(await ajustements()).toEqual([`${DEBUT}:depart:2210`, `${LUNDI}:lente:2110`])
    const apres = await etat()
    expect(apres.profil.cibleManuelleKcal).toBe(2110)
    expect(apres.profil.poidsKg).toBe(80.2)
    const jours = apres.jours.filter((j) => j.date >= LUNDI)
    expect(jours.length).toBeGreaterThan(0)
    for (const j of jours) expect(j.plan.cibles.cibleJourKcal, j.date).toBe(2110)

    await nuit('2026-12-07T20:00:00Z')
    expect(await ajustements()).toEqual([`${DEBUT}:depart:2210`, `${LUNDI}:lente:2110`])
    expect((await etat()).profil).toEqual(apres.profil)
  }, 60_000)
})
