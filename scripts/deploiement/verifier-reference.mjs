// Compare les empreintes des données de référence du projet à supabase/donnees-empreintes.json (code de sortie 1 si elles diffèrent).
// Usage : SUPABASE_ACCESS_TOKEN=… NODE_USE_ENV_PROXY=1 node scripts/deploiement/verifier-reference.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from './api.mjs';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const attendues = JSON.parse(readFileSync(join(racine, 'supabase', 'donnees-empreintes.json'), 'utf8')).tables;
const lignes = await sql(readFileSync(join(racine, 'supabase', 'verifier-reference.sql'), 'utf8'));
let ok = true;
for (const l of lignes) {
  const a = attendues[l.table];
  const egal = a && Number(l.count) === a.count && l.md5 === a.md5;
  ok &&= Boolean(egal);
  console.log(`${egal ? 'OK ' : 'ÉCART'} ${l.table} : ${l.count} lignes, md5 ${l.md5}${egal ? '' : ` (attendu ${a?.count} / ${a?.md5})`}`);
}
if (lignes.length !== Object.keys(attendues).length) ok = false;
process.exit(ok ? 0 : 1);
