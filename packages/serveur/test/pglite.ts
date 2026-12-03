import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite, type Transaction } from '@electric-sql/pglite'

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
