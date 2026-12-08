/**
 * Génère les icônes PNG de l'appli à partir de public/icone.svg (monogramme de la charte Potager) :
 * - public/icone-192.png et public/icone-512.png (manifeste) ;
 * - public/apple-touch-icon.png, 180 × 180 (écran d'accueil de l'iPhone).
 *
 * Les PNG sont commités : la construction (Vercel) n'en a pas besoin. À relancer seulement si l'icône change :
 *   npm run icones -w @cuisine/appli
 * Utilise le Chromium et le Playwright préinstallés sur le poste (trouvés par NODE_PATH) ; aucune dépendance ajoutée.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const publics = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const svg = await readFile(join(publics, 'icone.svg'));
const source = `data:image/svg+xml;base64,${svg.toString('base64')}`;

const navigateur = await chromium.launch();
try {
  for (const [fichier, taille] of [['icone-192.png', 192], ['icone-512.png', 512], ['apple-touch-icon.png', 180]]) {
    const page = await navigateur.newPage({ viewport: { width: taille, height: taille }, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0"><img src="${source}" width="${taille}" height="${taille}" style="display:block"></body></html>`);
    await page.locator('img').evaluate((img) => img.decode());
    await writeFile(join(publics, fichier), await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: taille, height: taille } }));
    await page.close();
    console.log(`${fichier} : ${taille} × ${taille}`);
  }
} finally {
  await navigateur.close();
}
