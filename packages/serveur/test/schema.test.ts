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
  pesee: (u) => `insert into public.pesee (utilisateur_id, date, poids_kg) values ('${u}', '2026-12-03', 72.4)`,
  fringale: (u) => `insert into public.fringale (utilisateur_id, date, moments) values ('${u}', '2026-12-03', '{soir}')`,
  ecart: (u) => `insert into public.ecart (utilisateur_id, id, date, taille) values ('${u}', 'e1', '2026-12-03', 'petit')`,
  ajustement_cible: (u) =>
    `insert into public.ajustement_cible (utilisateur_id, date, ancienne_kcal, nouvelle_kcal, raison, pente_kg_semaine, rythme_kg_semaine) values ('${u}', '2026-12-03', 1800, 1700, 'lente', -0.1, 0.5)`,
}
// Mêmes insertions avec des clés neuves : n'échouent que par la RLS, jamais par collision.
const LISTE_NEUVE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const neuves: Record<string, (u: string, liste: string) => string> = {
  profil: (u) => `insert into public.profil (utilisateur_id) values ('${u}') on conflict do nothing`,
  plan_jour: (u) =>
    `insert into public.plan_jour (utilisateur_id, date, plan, ajustements) values ('${u}', '2027-01-01', '{}', '{}')`,
  preparation: (u) =>
    `insert into public.preparation (utilisateur_id, id, donnees) values ('${u}', 'neuve', '{}')`,
  retour: insertions.retour!,
  prix_utilisateur: (u) =>
    `insert into public.prix_utilisateur (utilisateur_id, ingredient_id, prix) values ('${u}', 'ing2', 2)`,
  liste_courses: (u) =>
    `insert into public.liste_courses (id, utilisateur_id, du, au, faite_le) values ('${LISTE_NEUVE}', '${u}', '2027-01-01', '2027-01-02', now())`,
  article_coche: (u, l) =>
    `insert into public.article_coche (utilisateur_id, liste_id, ingredient_id) values ('${u}', '${l}', 'ing2')`,
  abonnement_push: (u) =>
    `insert into public.abonnement_push (utilisateur_id, endpoint, p256dh, auth) values ('${u}', 'https://push.test/neuf', 'k', 'a')`,
  pesee: (u) => `insert into public.pesee (utilisateur_id, date, poids_kg) values ('${u}', '2027-01-01', 72.4)`,
  fringale: (u) => `insert into public.fringale (utilisateur_id, date, moments) values ('${u}', '2027-01-01', '{}')`,
  ecart: (u) => `insert into public.ecart (utilisateur_id, id, date, taille) values ('${u}', 'neuf', '2027-01-01', 'petit')`,
  ajustement_cible: insertions.ajustement_cible!,
}
const tablesUtilisateur = Object.keys(insertions)
const tablesReference = ['ingredient', 'recette', 'accompagnement']

async function deuxUtilisateurs(db: PGlite) {
  // La garde « compte unique » est testée à part ; ici on a besoin de deux comptes.
  await db.exec('alter table auth.users disable trigger un_seul_compte')
  await creerUtilisateur(db, A)
  await creerUtilisateur(db, B)
  await db.exec(`insert into public.ingredient (id, donnees) values ('ing1', '{}'), ('ing2', '{}')`)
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
      enTantQue(db, 'authenticated', A, (tx) => tx.exec(neuves[t]!(B, LISTE_B))),
    ).rejects.toThrow(/row-level security/)
  })

  it('profil : insertion croisée neuve refusée par la RLS (pas de collision possible)', async () => {
    await deuxUtilisateurs(db)
    await expect(
      enTantQue(db, 'authenticated', A, (tx) =>
        tx.exec(`insert into public.profil (utilisateur_id) values ('${B}')`),
      ),
    ).rejects.toThrow(/row-level security/)
  })

  it.each(tablesUtilisateur)('%s : TRUNCATE interdit à authenticated', async (t) => {
    await creerUtilisateur(db, A)
    await expect(
      enTantQue(db, 'authenticated', A, (tx) => tx.exec(`truncate public.${t}`)),
    ).rejects.toThrow(/permission denied/)
  })

  it('séquence de retour fermée à anon ; insertion propriétaire toujours possible', async () => {
    await creerUtilisateur(db, A)
    await expect(
      enTantQue(db, 'anon', null, (tx) => tx.query('select last_value from public.retour_id_seq')),
    ).rejects.toThrow(/permission denied/)
    await enTantQue(db, 'authenticated', A, (tx) =>
      tx.exec(`insert into public.retour (recette_id, date, type) values ('r1', '2026-12-03', 'like')`),
    )
  })

  it('une coche ne peut pas viser la liste d\'un autre', async () => {
    await deuxUtilisateurs(db)
    await db.exec(insertions.liste_courses!(B, LISTE_B))
    await expect(
      enTantQue(db, 'authenticated', A, (tx) =>
        tx.exec(
          `insert into public.article_coche (utilisateur_id, liste_id, ingredient_id) values ('${A}', '${LISTE_B}', 'ing1')`,
        ),
      ),
    ).rejects.toThrow(/foreign key|violates/)
  })

  it.each(tablesUtilisateur)('%s : le propriétaire insère, modifie et supprime', async (t) => {
    await creerUtilisateur(db, A)
    await db.exec(`insert into public.ingredient (id, donnees) values ('ing1', '{}')`)
    const colonne: Record<string, string> = {
      profil: "version = 1", plan_jour: "approvisionne = true", preparation: "donnees = '{\"a\":1}'",
      retour: "recette_id = 'r2'", prix_utilisateur: "prix = 3", liste_courses: "faite_le = now()",
      article_coche: "ingredient_id = ingredient_id", abonnement_push: "auth = 'b'",
      pesee: 'poids_kg = 71', fringale: "moments = '{matin}'", ecart: "taille = 'gros'",
      ajustement_cible: 'nouvelle_kcal = 1600',
    }
    await enTantQue(db, 'authenticated', A, async (tx) => {
      // Sans utilisateur_id : la valeur par défaut auth.uid() doit passer la RLS.
      if (t === 'article_coche') await tx.exec(insertions.liste_courses!(A, LISTE_A).replace(`'${A}', `, '').replace('utilisateur_id, ', ''))
      await tx.exec(insertions[t]!(A, LISTE_A).replace(`'${A}', `, '').replace('utilisateur_id, ', '').replace('(utilisateur_id)', '(version)').replace(`values ('${A}')`, 'values (0)'))
      const m = await tx.query(`update public.${t} set ${colonne[t]}`)
      expect(m.affectedRows).toBe(1)
      const d = await tx.query(`delete from public.${t}`)
      expect(d.affectedRows).toBe(1)
    })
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
      const r = await db.query<{ ok: boolean }>(
        `select has_function_privilege('${role}', 'prive.un_seul_compte()', 'execute') as ok`,
      )
      expect(r.rows[0]!.ok).toBe(false)
    }
  })

  it('compte unique', async () => {
    await creerUtilisateur(db)
    await expect(creerUtilisateur(db)).rejects.toThrow(/compte_unique/)
  })

  it('cron.unschedule d\'un job inconnu lève une erreur', async () => {
    await db.exec(`select cron.schedule('x', '* * * * *', 'select 1')`)
    expect((await db.query<{ r: boolean }>(`select cron.unschedule('x') as r`)).rows[0]!.r).toBe(true)
    await expect(db.exec(`select cron.unschedule('x')`)).rejects.toThrow(/could not find valid entry/)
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

    it('pesée : 29 kg et 301 kg refusés, 30 et 300 acceptés', async () => {
      for (const kg of [29, 301]) {
        await expect(
          db.exec(`insert into public.pesee (utilisateur_id, date, poids_kg) values ('${A}', '2026-12-03', ${kg})`),
        ).rejects.toThrow(/pesee_poids_kg_check/)
      }
      await db.exec(`insert into public.pesee (utilisateur_id, date, poids_kg) values ('${A}', '2026-12-03', 30), ('${A}', '2026-12-04', 300)`)
    })

    it('fringale : moment « nuit » refusé, liste vide acceptée', async () => {
      await expect(
        db.exec(`insert into public.fringale (utilisateur_id, date, moments) values ('${A}', '2026-12-03', '{nuit}')`),
      ).rejects.toThrow(/fringale_moments_check/)
      await db.exec(`insert into public.fringale (utilisateur_id, date, moments) values ('${A}', '2026-12-03', '{}')`)
    })

    it('écart : taille « enorme » refusée', async () => {
      await expect(
        db.exec(`insert into public.ecart (utilisateur_id, id, date, taille) values ('${A}', 'e1', '2026-12-03', 'enorme')`),
      ).rejects.toThrow(/ecart_taille_check/)
    })

    it('ajustement de cible : raison inconnue refusée, les six acceptées', async () => {
      const ins = (raison: string) =>
        `insert into public.ajustement_cible (utilisateur_id, date, ancienne_kcal, nouvelle_kcal, raison, rythme_kg_semaine) values ('${A}', '2026-12-03', 1800, 1700, '${raison}', 0.5)`
      await expect(db.exec(ins('inconnue'))).rejects.toThrow(/ajustement_cible_raison_check/)
      for (const r of ['depart', 'manuel', 'lente', 'plancher', 'dans_le_rythme', 'rapide']) await db.exec(ins(r))
    })

    it('type de retour inconnu', async () => {
      await expect(
        db.exec(
          `insert into public.retour (utilisateur_id, recette_id, date, type) values ('${A}', 'r1', '2026-12-03', 'inconnu')`,
        ),
      ).rejects.toThrow(/check/)
    })

    it('retour accepte retrait_exclusion', async () => {
      await enTantQue(db, 'authenticated', A, (tx) =>
        tx.exec(`insert into public.retour (recette_id, date, type) values ('r1', '2026-12-03', 'retrait_exclusion')`),
      )
      const r = await db.query<{ type: string }>(`select type from public.retour where utilisateur_id = '${A}'`)
      expect(r.rows).toEqual([{ type: 'retrait_exclusion' }])
    })

    it('retour refuse un type inconnu (contrainte retour_type_check, seule sur la colonne)', async () => {
      await expect(
        db.exec(
          `insert into public.retour (utilisateur_id, recette_id, date, type) values ('${A}', 'r1', '2026-12-03', 'retrait_like')`,
        ),
      ).rejects.toThrow(/retour_type_check/)
      const r = await db.query<{ conname: string }>(
        `select conname from pg_constraint where conrelid = 'public.retour'::regclass and contype = 'c' order by conname`,
      )
      expect(r.rows).toEqual([{ conname: 'retour_type_check' }])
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

describe('droits explicites (défauts stricts)', () => {
  it('jeu exact de privilèges par table et par rôle', async () => {
    const r = await db.query<{ table_name: string; grantee: string; p: string }>(
      `select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as p
       from information_schema.role_table_grants
       where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
       group by table_name, grantee`,
    )
    const obtenu: Record<string, string> = {}
    for (const l of r.rows) obtenu[`${l.table_name}/${l.grantee}`] = l.p
    const attendu: Record<string, string> = {}
    // service_role garde TRUNCATE, REFERENCES, TRIGGER par défaut ; information_schema ne montre pas MAINTAIN.
    for (const t of tablesUtilisateur) {
      attendu[`${t}/authenticated`] = 'DELETE,INSERT,SELECT,UPDATE'
      attendu[`${t}/service_role`] = 'DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE'
    }
    for (const t of tablesReference) {
      attendu[`${t}/authenticated`] = 'SELECT'
      attendu[`${t}/service_role`] = 'REFERENCES,SELECT,TRIGGER,TRUNCATE'
    }
    expect(obtenu).toEqual(attendu)
  })

  it('MAINTAIN absent pour anon et authenticated sur les 11 tables', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const t of [...tablesUtilisateur, ...tablesReference]) {
        const r = await db.query<{ ok: boolean }>(`select has_table_privilege($1, $2, 'MAINTAIN') as ok`, [role, `public.${t}`])
        expect(r.rows[0]!.ok, `${role} ${t}`).toBe(false)
      }
    }
  })

  it("une insertion dans retour réussit en authenticated (identité, sans droit sur la séquence)", async () => {
    await creerUtilisateur(db, A)
    await enTantQue(db, 'authenticated', A, (tx) => tx.exec(insertions.retour!(A, LISTE_A)))
  })
})

describe('prélude : défauts de fonctions stricts', () => {
  it("une fonction neuve de public n'est exécutable ni par PUBLIC, ni par anon, ni par authenticated", async () => {
    await db.exec('create function public.fonction_neuve() returns int language sql as $$ select 1 $$')
    const r = await db.query<{ role: string; ok: boolean }>(
      `select r as role, has_function_privilege(r, 'public.fonction_neuve()', 'execute') as ok
       from unnest(array['anon', 'authenticated', 'service_role']) as r`,
    )
    expect(r.rows.map((l) => [l.role, l.ok])).toEqual([
      ['anon', false],
      ['authenticated', false],
      ['service_role', false],
    ])
  })
})
