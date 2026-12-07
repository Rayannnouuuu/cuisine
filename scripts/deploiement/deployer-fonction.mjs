// Déploie la fonction `cuisine` à partir du fichier construit (npm run fonctions:construire), à l'identique, par l'API de gestion.
// Usage : SUPABASE_ACCESS_TOKEN=… NODE_USE_ENV_PROXY=1 node scripts/deploiement/deployer-fonction.mjs
// verify_jwt=false : la fonction authentifie elle-même (jeton de tâches ou JWT de l'utilisateur transmis à PostgREST).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REF } from './api.mjs';

const fichier = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', '.build', 'cuisine', 'index.ts');
if (!existsSync(fichier)) {
  console.error('Fichier construit introuvable (supabase/.build/cuisine/index.ts) : lance d\'abord « npm run fonctions:construire ».');
  process.exit(2);
}
const jeton = process.env.SUPABASE_ACCESS_TOKEN;
if (!jeton) {
  console.error('SUPABASE_ACCESS_TOKEN manquant.');
  process.exit(2);
}
const formulaire = new FormData();
formulaire.append('metadata', new Blob([JSON.stringify({ entrypoint_path: 'index.ts', name: 'cuisine', verify_jwt: false })], { type: 'application/json' }));
formulaire.append('file', new Blob([readFileSync(fichier)], { type: 'application/typescript' }), 'index.ts');
const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/functions/deploy?slug=cuisine`, {
  method: 'POST', headers: { Authorization: `Bearer ${jeton.trim()}` }, body: formulaire,
});
const t = await r.text();
if (!r.ok) {
  console.error(`déploiement : ${r.status}`);
  process.exit(1);
}
const f = JSON.parse(t);
console.log(`fonction ${f.slug} : version ${f.version}, ${f.status}, verify_jwt=${f.verify_jwt}`);
