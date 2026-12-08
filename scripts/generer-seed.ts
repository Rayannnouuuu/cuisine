// Usage : npm run donnees:seed [-- --verifier]
// Génère la dernière version des migrations de données de référence depuis data/ (déterministe, triées par id), et leurs empreintes
// (supabase/donnees-empreintes.json : count et md5 par table, calculés dans PGlite par supabase/verifier-reference.sql).
// Avec --verifier : n'écrit rien ; code 1 si les fichiers committés diffèrent.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { lireEtValider } from './donnees.ts';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const verifier = process.argv.includes('--verifier');
const ENTETE = '-- Généré par scripts/generer-seed.ts — ne pas modifier.\n';

const d = lireEtValider(racine);
if (d.erreurs.size > 0) {
  for (const [fichier, msgs] of d.erreurs) {
    console.error(`\n${fichier} (${msgs.length} erreur${msgs.length > 1 ? 's' : ''})`);
    for (const m of msgs) console.error(`  - ${m}`);
  }
  process.exit(1);
}

const parId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function lignes(table: string, valeurs: readonly { id: string }[]): string {
  return [...valeurs].sort(parId).map((v) => {
    const json = JSON.stringify(v);
    if (json.includes('$json$') || v.id.includes("'")) throw new Error(`${table} ${v.id} : contenu incompatible avec la citation SQL`);
    return `insert into public.${table} (id, donnees) values ('${v.id}', $json$${json}$json$::jsonb) on conflict (id) do update set donnees = excluded.donnees;\n`;
  }).join('');
}

const MIGRATIONS = 'supabase/migrations';
const REQUETE = 'supabase/verifier-reference.sql';
/**
 * Version courante des données : seule celle-ci est (ré)écrite et vérifiée. Les migrations des versions précédentes
 * (20261202100300_donnees_ingredients.sql, 20261202100400_donnees_recettes.sql, déjà appliquées sur le projet
 * distant) ne sont jamais modifiées. Les insertions sont des upserts : la base finale égale la dernière version.
 * Le suffixe distingue le nom (Supabase rapproche les migrations par le nom après l'horodatage).
 */
const VERSION_DONNEES = { horodatage: '20261208100000', suffixe: '_v2' };
const { horodatage, suffixe } = VERSION_DONNEES;
const fichiers: Record<string, string> = {
  [`${MIGRATIONS}/${horodatage}_donnees_ingredients${suffixe}.sql`]:
    ENTETE + lignes('ingredient', [...d.ings.values()]) + lignes('accompagnement', d.accompagnements),
  [`${MIGRATIONS}/${horodatage}_donnees_recettes${suffixe}.sql`]: ENTETE + lignes('recette', d.recettes),
};

/**
 * count et md5 de chaque table de référence (C20) : migrations chargées dans PGlite (Postgres 17, même sortie texte
 * jsonb que Supabase) dans leur ordre, les migrations de données étant celles générées ici, puis REQUETE exécutée.
 * Comme les tests, le prélude remplace les extensions de Supabase.
 */
async function empreintes(): Promise<string> {
  const lire = (chemin: string): string => fichiers[chemin] ?? readFileSync(join(racine, chemin), 'utf8');
  const noms = new Set([
    ...readdirSync(join(racine, MIGRATIONS)).map((f) => `${MIGRATIONS}/${f}`),
    ...Object.keys(fichiers),
  ]);
  const db = new PGlite();
  try {
    await db.exec(lire('supabase/tests/prelude.sql'));
    for (const f of [...noms].filter((n) => n.endsWith('.sql') && !n.endsWith('_extensions.sql')).sort()) await db.exec(lire(f));
    const r = await db.query<{ table: string; count: number; md5: string }>(lire(REQUETE));
    const tables = Object.fromEntries(r.rows.map((x) => [x.table, { count: x.count, md5: x.md5 }]));
    return `${JSON.stringify({ requete: REQUETE, tables }, null, 2)}\n`;
  } finally {
    await db.close();
  }
}
fichiers['supabase/donnees-empreintes.json'] = await empreintes();

let perimes = 0;
for (const [chemin, contenu] of Object.entries(fichiers)) {
  const complet = join(racine, chemin);
  if (verifier) {
    if (!existsSync(complet) || readFileSync(complet, 'utf8') !== contenu) {
      console.error(`${chemin} : périmé, relancer npm run donnees:seed`);
      perimes++;
    }
  } else {
    writeFileSync(complet, contenu);
    console.log(`${chemin} : ${Buffer.byteLength(contenu)} octets`);
  }
}
process.exit(perimes > 0 ? 1 : 0);
