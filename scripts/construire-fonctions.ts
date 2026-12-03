// Usage : npm run fonctions:construire [-- --sortie <dossier>]
// Produit <dossier>/cuisine/index.ts (par défaut supabase/.build/cuisine/index.ts) : la fonction Deno `cuisine`
// en un seul fichier, toutes dépendances incluses, prêt pour deploy_edge_function.
import { statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--sortie');
if (i >= 0 && !process.argv[i + 1]) {
  console.error('--sortie attend un dossier');
  process.exit(1);
}
const dossier = i >= 0 ? resolve(process.argv[i + 1]!) : join(racine, 'supabase', '.build');
const sortie = join(dossier, 'cuisine', 'index.ts');

await build({
  entryPoints: [join(racine, 'supabase', 'functions', 'cuisine', 'index.ts')],
  outfile: sortie,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  minify: true,
  // platform 'neutral' ne lit ni `module` ni `main` par défaut. Les paquets actuels passent par `exports`
  // (condition `default`) ; ceci couvre une future dépendance sans `exports`.
  mainFields: ['module', 'main'],
  banner: { js: '// @ts-nocheck\n// Généré par scripts/construire-fonctions.ts — ne pas modifier.' },
  logLevel: 'warning',
});

console.log(`${sortie} (${(statSync(sortie).size / 1024).toFixed(0)} Ko)`);
