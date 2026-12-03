import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chargerIngredients } from '../../core/src/index.ts'
import type { Accompagnement, ExtraitCiqual, IngredientSource, Recette } from '../../core/src/index.ts'
import { baseDeTest, creerUtilisateur, enTantQue } from './pglite.ts'

const racine = fileURLToPath(new URL('../../../', import.meta.url))
const lire = <T>(chemin: string): T => JSON.parse(readFileSync(join(racine, chemin), 'utf8')) as T
const parId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

let db: PGlite
let reference: { ingredients: unknown[]; recettes: unknown[]; accompagnements: unknown[] }
beforeAll(async () => {
  db = await baseDeTest({ donnees: true })
  const sub = await creerUtilisateur(db)
  reference = await enTantQue(db, 'authenticated', sub, async (tx) => {
    const r = await tx.query<{ r: typeof reference }>('select public.charger_reference() as r')
    return r.rows[0]!.r
  })
}, 60_000)
afterAll(async () => {
  await db.close()
})

describe('données de référence', () => {
  it('les ingrédients de charger_reference égalent ceux du cœur, triés par id', () => {
    const attendu = [...chargerIngredients(
      lire<IngredientSource[]>('data/ingredients.json'),
      lire<ExtraitCiqual>('data/ciqual-extrait.json'),
    ).values()].sort(parId)
    expect(attendu.length).toBeGreaterThan(200)
    expect(reference.ingredients).toEqual(attendu)
  })

  it('les recettes égalent celles de data/recettes, triées par id', () => {
    const attendu = readdirSync(join(racine, 'data/recettes'))
      .filter((f) => f.endsWith('.json'))
      .flatMap((f) => lire<Recette[]>(`data/recettes/${f}`))
      .sort(parId)
    expect(attendu.length).toBeGreaterThan(200)
    expect(reference.recettes).toEqual(attendu)
  })

  it("le catalogue d'accompagnements est identique, trié par id", () => {
    const attendu = lire<Accompagnement[]>('data/accompagnements.json').sort(parId)
    expect(attendu.length).toBeGreaterThan(0)
    expect(reference.accompagnements).toEqual(attendu)
  })

  it('C20 : les empreintes publiées égalent celles calculées dans PGlite (count et md5 par table)', async () => {
    interface Empreinte { count: number; md5: string }
    const publiees = lire<{ requete: string; tables: Record<string, Empreinte> }>('supabase/donnees-empreintes.json')
    expect(publiees.requete).toBe('supabase/verifier-reference.sql')
    const r = await db.query<Empreinte & { table: string }>(readFileSync(join(racine, publiees.requete), 'utf8'))
    const calculees = Object.fromEntries(r.rows.map((x) => [x.table, { count: x.count, md5: x.md5 }]))
    expect(Object.keys(calculees)).toEqual(['accompagnement', 'ingredient', 'recette'])
    expect(calculees).toEqual(publiees.tables)
    expect(calculees.ingredient!.count).toBe(reference.ingredients.length)
    expect(calculees.recette!.count).toBe(reference.recettes.length)
    expect(calculees.accompagnement!.count).toBe(reference.accompagnements.length)
  })

  it.each(['20261202100300_donnees_ingredients.sql', '20261202100400_donnees_recettes.sql'])(
    'chaque migration générée fait moins de 900 Ko (%s)',
    (f) => {
      expect(statSync(join(racine, 'supabase/migrations', f)).size).toBeLessThan(900 * 1024)
    },
  )
})
