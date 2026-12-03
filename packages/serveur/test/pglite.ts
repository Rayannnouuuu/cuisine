import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { ErreurAuth, ErreurConflit, ErreurDepot } from '../src/depot.ts'
import type { Depot } from '../src/depot.ts'
import type { EtatUtilisateur, Reference } from '../src/etat.ts'
import type { AbonnementPush, ClesVapid } from '../src/push.ts'

const racine = fileURLToPath(new URL('../../../supabase/', import.meta.url))

export async function baseDeTest(options: { donnees?: boolean } = {}): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(readFileSync(join(racine, 'tests/prelude.sql'), 'utf8'))
  const dossier = join(racine, 'migrations')
  const fichiers = readdirSync(dossier)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => !f.endsWith('_extensions.sql'))
    .filter((f) => !f.includes('_donnees_') || options.donnees === true)
    .sort()
  for (const f of fichiers) await db.exec(readFileSync(join(dossier, f), 'utf8'))
  return db
}

export async function creerUtilisateur(db: PGlite, id?: string): Promise<string> {
  const r = id
    ? await db.query<{ id: string }>(
        'insert into auth.users (id, email) values ($1, $2) returning id',
        [id, `${id}@exemple.test`],
      )
    : await db.query<{ id: string }>(
        `insert into auth.users (email) values ('u' || gen_random_uuid() || '@exemple.test') returning id`,
      )
  return r.rows[0]!.id
}

export async function enTantQue<T>(
  db: PGlite,
  role: 'anon' | 'authenticated' | 'service_role',
  sub: string | null,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`)
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub, role }),
    ])
    return fn(tx)
  })
}

/** Traduit une erreur SQL comme le ferait depotPostgrest à partir de la réponse de PostgREST. */
function traduireErreur(e: unknown): Error {
  const message = e instanceof Error ? e.message : String(e)
  if (message === 'conflit') return new ErreurConflit(message)
  if (message === 'non_authentifie' || message === 'acces_refuse') return new ErreurAuth(message)
  return new ErreurDepot(message)
}

/**
 * Dépôt de test : appelle les mêmes fonctions SQL que depotPostgrest, dans `enTantQue(role, sub)`.
 * `authenticated` + sub = l'appli avec le jeton de l'utilisateur ; `service_role` = les tâches (clé secrète).
 */
export function depotPglite(
  db: PGlite,
  o: { role: 'authenticated' | 'service_role'; sub?: string | null },
): Depot {
  const lignes = async <T>(sql: string, params: unknown[] = []): Promise<T[]> => {
    try {
      return await enTantQue(db, o.role, o.sub ?? null, async (tx) => (await tx.query<T>(sql, params)).rows)
    } catch (e) {
      throw traduireErreur(e)
    }
  }
  const valeur = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
    (await lignes<{ r: T }>(sql, params))[0]!.r
  return {
    chargerReference: () => valeur<Reference>('select public.charger_reference() as r'),
    chargerEtat: (du, au, utilisateur) =>
      valeur<EtatUtilisateur | null>('select public.charger_etat($1::date, $2::date, $3::uuid) as r', [du, au, utilisateur ?? null]),
    enregistrer: (e, utilisateur) =>
      valeur<{ version: number; listeId: string | null }>('select public.enregistrer_etat($1::jsonb, $2::uuid) as r', [
        JSON.stringify(e),
        utilisateur ?? null,
      ]),
    verifierJetonTaches: (jeton) => valeur<boolean>('select public.taches_verifier($1) as r', [jeton]),
    utilisateurs: async () =>
      (await lignes<{ u: string }>('select u::text as u from public.taches_utilisateurs() u')).map((x) => x.u),
    notificationsDues: async (maintenant) =>
      (
        await lignes<{ utilisateur: string; date: string }>(
          'select utilisateur_id::text as utilisateur, date_locale::text as date from public.taches_notifications_dues($1::timestamptz)',
          [maintenant.toISOString()],
        )
      ).map((x) => ({ utilisateur: x.utilisateur, date: x.date })),
    marquerNotifie: async (utilisateur, date) => {
      await lignes('select public.taches_marquer_notifie($1::uuid, $2::date)', [utilisateur, date])
    },
    abonnements: (utilisateur) => valeur<AbonnementPush[]>('select public.taches_abonnements($1::uuid) as r', [utilisateur]),
    supprimerAbonnement: async (utilisateur, endpoint) => {
      await lignes('select public.taches_supprimer_abonnement($1::uuid, $2)', [utilisateur, endpoint])
    },
    clesVapid: () => valeur<ClesVapid | null>('select public.taches_cles_vapid() as r'),
    enregistrerClesVapid: (c) =>
      valeur<boolean>('select public.taches_enregistrer_cles_vapid($1, $2) as r', [c.publique, c.privee]),
  }
}
