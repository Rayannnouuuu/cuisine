import { randomUUID } from 'node:crypto'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PREFS_A, PROFIL_A, PROFIL_B } from '../../../scripts/profils.ts'
import { baseDeTest, creerUtilisateur, enTantQue } from './pglite.ts'

type Role = 'anon' | 'authenticated' | 'service_role'

let db: PGlite
beforeAll(async () => {
  db = await baseDeTest()
  // La garde « compte unique » est testée à part ; ici on a besoin de plusieurs comptes.
  await db.exec('alter table auth.users disable trigger un_seul_compte')
  await db.exec(`insert into public.ingredient (id, donnees) values ('ing1', '{}'), ('ing2', '{}')`)
})
afterAll(async () => {
  await db.close()
})

async function nouvelUtilisateur(): Promise<string> {
  return creerUtilisateur(db, randomUUID())
}

async function appeler<T = unknown>(role: Role, sub: string | null, sql: string, params: unknown[] = []): Promise<T> {
  return enTantQue(db, role, sub, async (tx) => {
    const r = await tx.query<{ r: T }>(sql, params)
    return r.rows[0]!.r
  })
}

const enregistrer = (sub: string, ecritures: object, role: Role = 'authenticated', cible: string | null = null) =>
  appeler<{ version: number; listeId: string | null }>(
    role,
    role === 'service_role' ? null : sub,
    'select public.enregistrer_etat($1::jsonb, $2::uuid) as r',
    [JSON.stringify(ecritures), cible],
  )
const charger = (sub: string, du = '2026-12-01', au = '2026-12-07', role: Role = 'authenticated', cible: string | null = null) =>
  appeler<Record<string, unknown> | null>(
    role,
    role === 'service_role' ? null : sub,
    'select public.charger_etat($1::date, $2::date, $3::uuid) as r',
    [du, au, cible],
  )

const profil = { profil: PROFIL_A, preferences: PREFS_A, reglages: { notifications: true } }
const jour = (date: string, approvisionne = false) => ({
  date,
  plan: { repas: [{ recetteId: 'r1' }] },
  ajustements: { 'ing1': 2 },
  approvisionne,
})
const prep = (id: string, dateLimite: string) => ({ id, recetteId: 'r1', dateLimite, portions: 2 })
const base = (extra: object = {}) => ({
  versionAttendue: 0,
  profil,
  retours: [],
  jours: [],
  preparations: [],
  preparationsSupprimees: [],
  ...extra,
})

describe('charger_etat / enregistrer_etat', () => {
  it('sans profil : null', async () => {
    const u = await nouvelUtilisateur()
    expect(await charger(u)).toBeNull()
  })

  it('création puis aller-retour exact', async () => {
    const u = await nouvelUtilisateur()
    const retour = { recetteId: 'r1', date: '2026-12-02', type: 'like' }
    const res = await enregistrer(
      u,
      base({
        jours: [jour('2026-12-03'), jour('2026-12-04', true)],
        preparations: [prep('p1', '2026-12-05')],
        retours: [retour],
        liste: { id: null, du: '2026-12-03', au: '2026-12-06', faite: false, ingredientsAchetes: [] },
      }),
    )
    expect(res.version).toBe(1)
    expect(res.listeId).toMatch(/^[0-9a-f-]{36}$/)
    expect(await charger(u)).toEqual({
      version: 1,
      profil: PROFIL_A,
      preferences: PREFS_A,
      reglages: { notifications: true },
      retours: [retour],
      pesees: [],
      fringales: [],
      ecarts: [],
      ajustementsCible: [],
      prixUtilisateur: {},
      jours: [jour('2026-12-03'), jour('2026-12-04', true)],
      preparations: [prep('p1', '2026-12-05')],
      ingredientsAchetes: [],
      listeOuverte: { id: res.listeId, du: '2026-12-03', au: '2026-12-06' },
    })
  })

  it('prixUtilisateur est restitué', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base())
    await db.query(`insert into public.prix_utilisateur (utilisateur_id, ingredient_id, prix) values ($1, 'ing1', 2.2)`, [u])
    expect((await charger(u))!.prixUtilisateur).toEqual({ ing1: 2.2 })
  })

  it('fenêtre : jours hors [du, au] et préparations périmées absents', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(
      u,
      base({
        jours: [jour('2026-11-30'), jour('2026-12-01'), jour('2026-12-07'), jour('2026-12-08')],
        preparations: [prep('vieille', '2026-11-30'), prep('limite', '2026-12-01'), prep('future', '2026-12-10')],
      }),
    )
    const etat = (await charger(u, '2026-12-01', '2026-12-07'))!
    expect((etat.jours as { date: string }[]).map((j) => j.date)).toEqual(['2026-12-01', '2026-12-07'])
    expect((etat.preparations as { id: string }[]).map((p) => p.id)).toEqual(['future', 'limite'])
  })

  it('conflit : version périmée, rien n écrit', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base({ jours: [jour('2026-12-03')] }))
    await enregistrer(u, { versionAttendue: 1, jours: [jour('2026-12-04')] })
    const avant = await charger(u)
    await expect(
      enregistrer(u, {
        versionAttendue: 1,
        jours: [jour('2026-12-05')],
        retours: [{ recetteId: 'r9', date: '2026-12-05', type: 'like' }],
        liste: { id: null, du: '2026-12-05', au: '2026-12-06', faite: false, ingredientsAchetes: [] },
      }),
    ).rejects.toThrow(/conflit/)
    const apres = await charger(u)
    expect(apres).toEqual(avant)
    expect(apres!.version).toBe(2)
    expect(apres!.listeOuverte).toBeNull()
  })

  it('profil_absent : sans profil, version attendue non nulle ou profil manquant', async () => {
    const u = await nouvelUtilisateur()
    await expect(enregistrer(u, base({ versionAttendue: 2 }))).rejects.toThrow(/profil_absent/)
    await expect(enregistrer(u, { versionAttendue: 0, jours: [] })).rejects.toThrow(/profil_absent/)
    expect(await charger(u)).toBeNull()
  })

  it('profil facultatif ensuite : le profil existant est conservé', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base())
    await enregistrer(u, { versionAttendue: 1, profil: { profil: PROFIL_B } })
    const etat = (await charger(u))!
    expect(etat.profil).toEqual(PROFIL_B)
    expect(etat.preferences).toEqual(PREFS_A)
  })

  describe('identité', () => {
    it('authenticated A qui vise B : acces_refuse', async () => {
      const a = await nouvelUtilisateur()
      const b = await nouvelUtilisateur()
      await expect(enregistrer(a, base(), 'authenticated', b)).rejects.toThrow(/acces_refuse/)
      await expect(charger(a, '2026-12-01', '2026-12-07', 'authenticated', b)).rejects.toThrow(/acces_refuse/)
      expect(await charger(b)).toBeNull()
    })

    it('authenticated qui vise lui-même : réussit', async () => {
      const a = await nouvelUtilisateur()
      expect((await enregistrer(a, base(), 'authenticated', a)).version).toBe(1)
    })

    it('anon : permission denied', async () => {
      await expect(enregistrer('', base(), 'anon')).rejects.toThrow(/permission denied/)
      await expect(charger('', '2026-12-01', '2026-12-07', 'anon')).rejects.toThrow(/permission denied/)
    })

    it('service_role sans p_utilisateur : non_authentifie ; avec : réussit', async () => {
      const a = await nouvelUtilisateur()
      await expect(enregistrer(a, base(), 'service_role')).rejects.toThrow(/non_authentifie/)
      await expect(charger(a, '2026-12-01', '2026-12-07', 'service_role')).rejects.toThrow(/non_authentifie/)
      expect((await enregistrer(a, base(), 'service_role', a)).version).toBe(1)
      expect((await charger(a, '2026-12-01', '2026-12-07', 'service_role', a))!.version).toBe(1)
    })

    it('service_role ne lit que l utilisateur visé', async () => {
      const a = await nouvelUtilisateur()
      const b = await nouvelUtilisateur()
      await enregistrer(a, base({ jours: [jour('2026-12-03')] }))
      await enregistrer(b, base({ jours: [jour('2026-12-04')] }))
      const etat = (await charger(a, '2026-12-01', '2026-12-07', 'service_role', b))!
      expect((etat.jours as { date: string }[]).map((j) => j.date)).toEqual(['2026-12-04'])
    })
  })

  it('préparations supprimées', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base({ preparations: [prep('p1', '2026-12-05'), prep('p2', '2026-12-06')] }))
    await enregistrer(u, { versionAttendue: 1, preparationsSupprimees: ['p1', 'inconnue'] })
    expect(((await charger(u))!.preparations as { id: string }[]).map((p) => p.id)).toEqual(['p2'])
  })

  it('upsert des jours et des préparations', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base({ jours: [jour('2026-12-03')], preparations: [prep('p1', '2026-12-05')] }))
    await enregistrer(u, {
      versionAttendue: 1,
      jours: [jour('2026-12-03', true)],
      preparations: [{ ...prep('p1', '2026-12-05'), portions: 4 }],
    })
    const etat = (await charger(u))!
    expect(etat.jours).toEqual([jour('2026-12-03', true)])
    expect(etat.preparations).toEqual([{ ...prep('p1', '2026-12-05'), portions: 4 }])
  })

  it('listes : création, faite, nouvelle liste ouverte', async () => {
    const u = await nouvelUtilisateur()
    const r1 = await enregistrer(
      u,
      base({ liste: { id: null, du: '2026-12-03', au: '2026-12-06', faite: false, ingredientsAchetes: [] } }),
    )
    expect(r1.listeId).not.toBeNull()
    const r2 = await enregistrer(u, {
      versionAttendue: 1,
      liste: { id: r1.listeId, du: '2026-12-03', au: '2026-12-06', faite: true, ingredientsAchetes: ['ing2', 'ing1', 'ing2'] },
    })
    expect(r2).toEqual({ version: 2, listeId: r1.listeId })
    const etat = (await charger(u))!
    expect(etat.ingredientsAchetes).toEqual(['ing1', 'ing2'])
    expect(etat.listeOuverte).toBeNull()
    const faiteLe = await db.query<{ faite_le: string | null }>('select faite_le from public.liste_courses where id = $1', [r1.listeId])
    expect(faiteLe.rows[0]!.faite_le).not.toBeNull()

    const r3 = await enregistrer(u, {
      versionAttendue: 2,
      liste: { id: null, du: '2026-12-07', au: '2026-12-10', faite: false, ingredientsAchetes: [] },
    })
    expect(r3.listeId).not.toBe(r1.listeId)
    expect((await charger(u))!.listeOuverte).toEqual({ id: r3.listeId, du: '2026-12-07', au: '2026-12-10' })
  })

  it('listes : les achats d une liste dont au < du sont exclus', async () => {
    const u = await nouvelUtilisateur()
    const r = await enregistrer(
      u,
      base({ liste: { id: null, du: '2026-11-20', au: '2026-11-25', faite: true, ingredientsAchetes: ['ing1'] } }),
    )
    expect(r.listeId).not.toBeNull()
    expect((await charger(u, '2026-12-01', '2026-12-07'))!.ingredientsAchetes).toEqual([])
  })

  it('une seconde liste ouverte : conflit', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base({ liste: { id: null, du: '2026-12-03', au: '2026-12-06', faite: false, ingredientsAchetes: [] } }))
    await expect(
      enregistrer(u, {
        versionAttendue: 1,
        liste: { id: null, du: '2026-12-03', au: '2026-12-06', faite: false, ingredientsAchetes: [] },
      }),
    ).rejects.toThrow(/conflit/)
  })

  it('liste d un autre utilisateur : liste_introuvable', async () => {
    const a = await nouvelUtilisateur()
    const b = await nouvelUtilisateur()
    const rb = await enregistrer(b, base({ liste: { id: null, du: '2026-12-03', au: '2026-12-06', faite: false, ingredientsAchetes: [] } }))
    await enregistrer(a, base())
    await expect(
      enregistrer(a, {
        versionAttendue: 1,
        liste: { id: rb.listeId, du: '2026-12-03', au: '2026-12-06', faite: true, ingredientsAchetes: ['ing1'] },
      }),
    ).rejects.toThrow(/liste_introuvable/)
    const l = await db.query<{ faite_le: string | null }>('select faite_le from public.liste_courses where id = $1', [rb.listeId])
    expect(l.rows[0]!.faite_le).toBeNull()
  })
})

const suivi = {
  pesees: [{ date: '2026-11-20', poidsKg: 73.2 }, { date: '2026-12-02', poidsKg: 72.4 }],
  fringales: [{ date: '2026-12-02', moments: ['matin', 'soir'] }, { date: '2026-12-03', moments: [] }],
  ecarts: [{ id: 'e1', date: '2026-12-03', taille: 'moyen' }],
  ajustementsCible: [
    { date: '2026-12-02', ancienneKcal: 1800, nouvelleKcal: 1700, raison: 'lente', penteKgSemaine: -0.1, rythmeKgSemaine: 0.5 },
    { date: '2026-12-02', ancienneKcal: 1700, nouvelleKcal: 1700, raison: 'depart', penteKgSemaine: null, rythmeKgSemaine: 0.5 },
  ],
}

describe('suivi : pesées, fringales, écarts, ajustements', () => {
  it('aller-retour complet des quatre listes (nombres JSON, tris)', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base(suivi))
    const etat = (await charger(u))!
    expect(etat.pesees).toEqual(suivi.pesees)
    expect(etat.fringales).toEqual(suivi.fringales)
    expect(etat.ecarts).toEqual(suivi.ecarts)
    expect(etat.ajustementsCible).toEqual(suivi.ajustementsCible)
  })

  it('la dernière pesée du jour remplace ; suppression par date et par id', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base(suivi))
    await enregistrer(u, {
      versionAttendue: 1,
      pesees: [{ date: '2026-12-02', poidsKg: 71.9 }],
      fringales: [{ date: '2026-12-02', moments: ['apres_midi'] }],
      ecarts: [{ id: 'e1', date: '2026-12-03', taille: 'gros' }, { id: 'e2', date: '2026-12-04', taille: 'petit' }],
    })
    let etat = (await charger(u))!
    expect(etat.pesees).toEqual([{ date: '2026-11-20', poidsKg: 73.2 }, { date: '2026-12-02', poidsKg: 71.9 }])
    expect((etat.fringales as { date: string; moments: string[] }[])[0]).toEqual({ date: '2026-12-02', moments: ['apres_midi'] })
    expect((etat.ecarts as { id: string; taille: string }[]).map((e) => [e.id, e.taille])).toEqual([['e1', 'gros'], ['e2', 'petit']])
    await enregistrer(u, { versionAttendue: 2, peseesSupprimees: ['2026-12-02'], ecartsSupprimes: ['e1'] })
    etat = (await charger(u))!
    expect(etat.pesees).toEqual([{ date: '2026-11-20', poidsKg: 73.2 }])
    expect((etat.ecarts as { id: string }[]).map((e) => e.id)).toEqual(['e2'])
  })

  it('fenêtre : fringales et écarts avant p_du absents, pesée ancienne présente', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base({
      pesees: [{ date: '2026-01-05', poidsKg: 80 }],
      fringales: [{ date: '2026-11-30', moments: ['soir'] }, { date: '2026-12-01', moments: ['soir'] }],
      ecarts: [{ id: 'v', date: '2026-11-30', taille: 'petit' }, { id: 'n', date: '2026-12-01', taille: 'petit' }],
      ajustementsCible: [{ date: '2026-01-05', ancienneKcal: 2000, nouvelleKcal: 1900, raison: 'manuel', penteKgSemaine: null, rythmeKgSemaine: 0.5 }],
    }))
    const etat = (await charger(u, '2026-12-01', '2026-12-07'))!
    expect(etat.pesees).toEqual([{ date: '2026-01-05', poidsKg: 80 }])
    expect((etat.fringales as { date: string }[]).map((f) => f.date)).toEqual(['2026-12-01'])
    expect((etat.ecarts as { id: string }[]).map((e) => e.id)).toEqual(['n'])
    expect(etat.ajustementsCible).toHaveLength(1)
  })

  it('écritures sans les nouvelles clés (ancienne forme) acceptées', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base(suivi))
    await enregistrer(u, { versionAttendue: 1, profil, retours: [], jours: [], preparations: [], preparationsSupprimees: [] })
    const etat = (await charger(u))!
    expect(etat.pesees).toHaveLength(2)
    expect(etat.ajustementsCible).toHaveLength(2)
  })

  it('service_role avec p_utilisateur', async () => {
    const u = await nouvelUtilisateur()
    const autre = await nouvelUtilisateur()
    await enregistrer(autre, base({ pesees: [{ date: '2026-12-02', poidsKg: 90 }] }))
    await enregistrer(u, base(suivi), 'service_role', u)
    const etat = (await charger(u, '2026-12-01', '2026-12-07', 'service_role', u))!
    expect(etat.pesees).toEqual(suivi.pesees)
    expect(etat.ecarts).toEqual(suivi.ecarts)
  })

  it('export : les quatre listes', async () => {
    const u = await nouvelUtilisateur()
    await enregistrer(u, base(suivi))
    const exp = await appeler<Record<string, any>>('authenticated', u, 'select public.exporter_donnees() as r')
    expect(exp.pesees).toEqual(suivi.pesees)
    expect(exp.fringales).toEqual(suivi.fringales)
    expect(exp.ecarts).toEqual(suivi.ecarts)
    expect(exp.ajustementsCible).toEqual(suivi.ajustementsCible)
    expect(JSON.stringify(exp)).not.toContain(u)
  })
})

describe('export et suppression', () => {
  it('export complet sans clés push', async () => {
    const u = await nouvelUtilisateur()
    const r = await enregistrer(
      u,
      base({
        jours: [jour('2026-12-03')],
        preparations: [prep('p1', '2026-12-05')],
        retours: [{ recetteId: 'r1', date: '2026-12-02', type: 'like' }],
        liste: { id: null, du: '2026-12-03', au: '2026-12-06', faite: false, ingredientsAchetes: [] },
      }),
    )
    await db.query(`insert into public.prix_utilisateur (utilisateur_id, ingredient_id, prix) values ($1, 'ing1', 2.2)`, [u])
    await db.query(`insert into public.article_coche (utilisateur_id, liste_id, ingredient_id) values ($1, $2, 'ing1')`, [u, r.listeId])
    await db.query(
      `insert into public.abonnement_push (utilisateur_id, endpoint, p256dh, auth) values ($1, 'https://push.test/x', 'CLE-P256', 'CLE-AUTH')`,
      [u],
    )
    const exp = await appeler<Record<string, any>>('authenticated', u, 'select public.exporter_donnees() as r')
    expect(Object.keys(exp).sort()).toEqual(
      ['abonnements', 'ajustementsCible', 'ecarts', 'fringales', 'jours', 'listes', 'pesees', 'preparations', 'prixUtilisateur', 'profil', 'retours'],
    )
    expect(exp.profil.profil).toEqual(PROFIL_A)
    expect(exp.jours).toHaveLength(1)
    expect(exp.preparations).toEqual([prep('p1', '2026-12-05')])
    expect(exp.retours).toHaveLength(1)
    expect(exp.prixUtilisateur).toEqual({ ing1: 2.2 })
    expect(exp.listes).toHaveLength(1)
    expect(exp.listes[0].articlesCoches).toEqual(['ing1'])
    expect(exp.abonnements).toEqual([{ endpoint: 'https://push.test/x', cree_le: expect.any(String) }])
    const texte = JSON.stringify(exp)
    expect(texte).not.toContain('CLE-P256')
    expect(texte).not.toContain('CLE-AUTH')
    expect(texte).not.toContain(u)
  })

  it('export : anon et service_role refusés', async () => {
    await expect(appeler('anon', null, 'select public.exporter_donnees() as r')).rejects.toThrow(/permission denied/)
    await expect(appeler('service_role', null, 'select public.exporter_donnees() as r')).rejects.toThrow(/permission denied/)
  })

  it('suppression : efface A et ses lignes, pas B', async () => {
    const a = await nouvelUtilisateur()
    const b = await nouvelUtilisateur()
    for (const u of [a, b]) {
      const r = await enregistrer(
        u,
        base({
          jours: [jour('2026-12-03')],
          preparations: [prep('p1', '2026-12-05')],
          retours: [{ recetteId: 'r1', date: '2026-12-02', type: 'like' }],
          liste: { id: null, du: '2026-12-03', au: '2026-12-06', faite: false, ingredientsAchetes: [] },
        }),
      )
      await db.query(`insert into public.article_coche (utilisateur_id, liste_id, ingredient_id) values ($1, $2, 'ing1')`, [u, r.listeId])
      await db.query(`insert into public.prix_utilisateur (utilisateur_id, ingredient_id, prix) values ($1, 'ing1', 2)`, [u])
      await db.query(`insert into public.abonnement_push (utilisateur_id, endpoint, p256dh, auth) values ($1, $2, 'k', 'a')`, [u, `https://p/${u}`])
    }
    await appeler('authenticated', a, 'select public.supprimer_mes_donnees() as r')
    const tables = ['profil', 'plan_jour', 'preparation', 'retour', 'prix_utilisateur', 'liste_courses', 'article_coche', 'abonnement_push']
    for (const t of tables) {
      const ra = await db.query<{ n: number }>(`select count(*)::int as n from public.${t} where utilisateur_id = $1`, [a])
      const rb = await db.query<{ n: number }>(`select count(*)::int as n from public.${t} where utilisateur_id = $1`, [b])
      expect([t, ra.rows[0]!.n]).toEqual([t, 0])
      expect([t, rb.rows[0]!.n]).toEqual([t, 1])
    }
    const users = await db.query<{ id: string }>('select id from auth.users where id in ($1, $2)', [a, b])
    expect(users.rows.map((x) => x.id)).toEqual([b])
  })

  it('suppression : sans identité, non_authentifie ; anon refusé', async () => {
    await expect(appeler('authenticated', null, 'select public.supprimer_mes_donnees() as r')).rejects.toThrow(/non_authentifie/)
    await expect(appeler('anon', null, 'select public.supprimer_mes_donnees() as r')).rejects.toThrow(/permission denied/)
  })
})

describe('charger_reference', () => {
  it('renvoie les trois listes triées', async () => {
    const ref = await baseDeTest()
    try {
      await ref.exec(`
        insert into public.ingredient (id, donnees) values ('b', '{"id":"b"}'), ('a', '{"id":"a"}');
        insert into public.recette (id, donnees) values ('r2', '{"id":"r2"}'), ('r1', '{"id":"r1"}');
        insert into public.accompagnement (id, donnees) values ('x', '{"id":"x"}')`)
      const attendu = {
        ingredients: [{ id: 'a' }, { id: 'b' }],
        recettes: [{ id: 'r1' }, { id: 'r2' }],
        accompagnements: [{ id: 'x' }],
      }
      for (const role of ['authenticated', 'service_role'] as const) {
        const r = await enTantQue(ref, role, null, async (tx) => (await tx.query<{ r: unknown }>('select public.charger_reference() as r')).rows[0]!.r)
        expect(r).toEqual(attendu)
      }
      await expect(
        enTantQue(ref, 'anon', null, (tx) => tx.query('select public.charger_reference()')),
      ).rejects.toThrow(/permission denied/)
    } finally {
      await ref.close()
    }
  })
})
