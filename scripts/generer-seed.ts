// Usage : npm run donnees:seed [-- --verifier]
// Génère les migrations de données de référence depuis data/ (déterministe, triées par id).
// Avec --verifier : n'écrit rien ; code 1 si les fichiers committés diffèrent.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const fichiers: Record<string, string> = {
  'supabase/migrations/20261202100300_donnees_ingredients.sql':
    ENTETE + lignes('ingredient', [...d.ings.values()]) + lignes('accompagnement', d.accompagnements),
  'supabase/migrations/20261202100400_donnees_recettes.sql': ENTETE + lignes('recette', d.recettes),
};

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
