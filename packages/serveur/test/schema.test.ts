import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { baseDeTest, creerUtilisateur, enTantQue } from './pglite.ts'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const LISTE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const LISTE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

// Une insertion par table d'utilisateur ; `liste` désigne la liste de courses du même utilisateur.
const insertions: Record<string, (u: string, liste: string) => string> = {
  profil: (u) => `insert into public.profil (utilisateur_id) values ('${u}')`,
  plan_jour: (u) =>
    `insert into public.plan_jour (utilisateur_id, date, plan, ajustements) values ('${u}', '2026-12-03', '{}', '{}')`,
  preparation: (u) =>
    `insert into public.preparation (utilisateur_id, id, donnees) values ('${u}', 'p1', '{}')`,
  retour: (u) =>
    `insert into public.retour (utilisateur_id, recette_id, date, type) values ('${u}', 'r1', '2026-12-03', 'like')`,
  prix_utilisateur: (u) =>
    `insert into public.prix_utilisateur (utilisateur_id, ingredient_id, prix) values ('${u}', 'ing1', 2)`,
  liste_courses: (u, l) =>
    `insert into public.liste_courses (id, utilisateur_id, du, au) values ('${l}', '${u}', '2026-12-03', '2026-12-06')`,
  article_coche: (u, l) =>
    `insert into public.article_coche (utilisateur_id, liste_id, ingredient_id) values ('${u}', '${l}', 'ing1')`,
  abonnement_push: (u) =>
    `insert into public.abonnement_push (utilisateur_id, endpoint, p256dh, auth) values ('${u}', 'https://push.test/${u}', 'k', 'a')`,
}
const tablesUtilisateur = Object.keys(insertions)
const tablesReference = ['ingredient', 'recette', 'accompagnement']

async function deuxUtilisateurs(db: PGlite) {
  // La garde « compte unique » est testée à part ; ici on a besoin de deux comptes.
  await db.exec('alter table auth.users disable trigger un_seul_compte')
  await creerUtilisateur(db, A)
  await creerUtilisateur(db, B)
  await db.exec(`insert into public.ingredient (id, donnees) values ('ing1', '{}')`)
}

async function insererTout(db: PGlite) {
  // liste_courses avant article_coche : l'ordre de `insertions` le garantit.
  for (const t of tablesUtilisateur) {
    await db.exec(insertions[t]!(A, LISTE_A))
    await db.exec(insertions[t]!(B, LISTE_B))
  }
}

let db: PGlite
beforeEach(async () => {
  db = await baseDeTest()
})

describe('schéma', () => {
  it('RLS activée sur toutes les tables de public', async () => {
    const r = await db.query(
      `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    )
    expect(r.rows).toEqual([])
  })

  it.each(tablesUtilisateur)('%s : chaque utilisateur ne voit que ses lignes', async (t) => {
    await deuxUtilisateurs(db)
    await insererTout(db)
    const n = await enTantQue(db, 'authenticated', A, async (tx) =>
      (await tx.query<{ n: number }>(`select count(*)::int as n from public.${t}`)).rows[0]!.n,
    )
    expect(n).toBe(1)
    await expect(
      enTantQue(db, 'authenticated', A, (tx) => tx.exec(insertions[t]!(B, LISTE_B))),
    ).rejects.toThrow(/row-level security|violates/)
  })

  it.each([...tablesUtilisateur, ...tablesReference])('anon ne lit rien dans %s', async (t) => {
    await expect(
      enTantQue(db, 'anon', null, (tx) => tx.query(`select * from public.${t}`)),
    ).rejects.toThrow(/permission denied/)
  })

  it.each(tablesUtilisateur)('anon n\'écrit rien dans %s', async (t) => {
    await deuxUtilisateurs(db)
    await expect(
      enTantQue(db, 'anon', null, (tx) => tx.exec(insertions[t]!(A, LISTE_A))),
    ).rejects.toThrow(/permission denied/)
  })

  it('référence en lecture seule', async () => {
    await creerUtilisateur(db, A)
    await db.exec(`insert into public.ingredient (id, donnees) values ('ing1', '{"a":1}')`)
    const rows = await enTantQue(db, 'authenticated', A, async (tx) =>
      (await tx.query(`select id from public.ingredient`)).rows,
    )
    expect(rows).toHaveLength(1)
    await expect(
      enTantQue(db, 'authenticated', A, (tx) =>
        tx.exec(`insert into public.ingredient (id, donnees) values ('x', '{}')`),
      ),
    ).rejects.toThrow(/permission denied/)
    await expect(
      enTantQue(db, 'authenticated', A, (tx) => tx.exec(`delete from public.ingredient`)),
    ).rejects.toThrow(/permission denied/)
  })

  it('la fonction de garde n\'est pas appelable par anon ni authenticated', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      await expect(
        enTantQue(db, role, null, (tx) => tx.query('select prive.un_seul_compte()')),
      ).rejects.toThrow(/permission denied/)
    }
  })

  it('compte unique', async () => {
    await creerUtilisateur(db)
    await expect(creerUtilisateur(db)).rejects.toThrow(/compte_unique/)
  })

  it('suppression en cascade', async () => {
    await deuxUtilisateurs(db)
    await insererTout(db)
    await db.exec('delete from auth.users')
    for (const t of tablesUtilisateur) {
      const r = await db.query<{ n: number }>(`select count(*)::int as n from public.${t}`)
      expect(r.rows[0]!.n, t).toBe(0)
    }
  })

  describe('contraintes', () => {
    beforeEach(async () => {
      await creerUtilisateur(db, A)
      await db.exec(`insert into public.ingredient (id, donnees) values ('ing1', '{}')`)
    })

    it('type de retour inconnu', async () => {
      await expect(
        db.exec(
          `insert into public.retour (utilisateur_id, recette_id, date, type) values ('${A}', 'r1', '2026-12-03', 'inconnu')`,
        ),
      ).rejects.toThrow(/check/)
    })

    it('prix nul', async () => {
      await expect(
        db.exec(
          `insert into public.prix_utilisateur (utilisateur_id, ingredient_id, prix) values ('${A}', 'ing1', 0)`,
        ),
      ).rejects.toThrow(/check/)
    })

    it('liste dont la fin précède le début', async () => {
      await expect(
        db.exec(
          `insert into public.liste_courses (utilisateur_id, du, au) values ('${A}', '2026-12-06', '2026-12-03')`,
        ),
      ).rejects.toThrow(/check/)
    })

    it('deux listes ouvertes', async () => {
      const sql = `insert into public.liste_courses (utilisateur_id, du, au) values ('${A}', '2026-12-03', '2026-12-06')`
      await db.exec(sql)
      await expect(db.exec(sql)).rejects.toThrow(/duplicate|unique/)
    })
  })
})
