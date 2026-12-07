// Applique, dans l'ordre, les migrations de supabase/migrations/ qui ne figurent pas encore dans l'historique du projet.
// Usage : SUPABASE_ACCESS_TOKEN=… NODE_USE_ENV_PROXY=1 node scripts/deploiement/appliquer-migrations.mjs [--essai]
// --essai : affiche seulement ce qui serait appliqué.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migration, migrationsAppliquees } from './api.mjs';

const dossier = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', 'migrations');
const essai = process.argv.includes('--essai');
const nom = (f) => f.replace(/^\d+_/, '').replace(/\.sql$/, '');

const deja = new Set((await migrationsAppliquees()).map((m) => m.name));
const aAppliquer = readdirSync(dossier).filter((f) => f.endsWith('.sql')).sort().filter((f) => !deja.has(nom(f)));
if (aAppliquer.length === 0) console.log('Aucune migration à appliquer.');
for (const f of aAppliquer) {
  const query = readFileSync(join(dossier, f), 'utf8');
  if (essai) {
    console.log(`à appliquer : ${f} (${query.length} o)`);
    continue;
  }
  await migration(nom(f), query);
  console.log(`appliquée : ${f} (${query.length} o)`);
}
