/**
 * Parcours de bout en bout (§3 « Qualité ») : l'appli construite (`vite build`), servie par `vite preview` avec les
 * en-têtes de sécurité de Vercel, dans le Chromium préinstallé, sur un téléphone de 390 × 844. Le serveur Supabase est
 * simulé par interception des requêtes vers son adresse (./serveurSimule.ts) : aucun accès réseau réel.
 *
 * Les cas s'enchaînent comme une vraie journée et partagent le même téléphone (contexte de navigation).
 * Lancement : `npm run e2e -w @cuisine/appli` (construit, puis lance ce fichier). Hors de `npm test`.
 * Captures d'écran facultatives : variable d'environnement E2E_CAPTURES (un dossier).
 */
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import type { PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ajouterJours } from '@cuisine/core';
import type { Creneau } from '@cuisine/core';
import { resumeDuJour } from '@cuisine/serveur';
import { lireEtValider } from '../../../scripts/donnees.ts';
import { chromium } from './playwright.ts';
import type { Contexte, Navigateur, Page } from './playwright.ts';
import { ServeurSimule, URL_SUPABASE } from './serveurSimule.ts';

const RACINE_APPLI = join(dirname(fileURLToPath(import.meta.url)), '..');
const RACINE_DEPOT = join(RACINE_APPLI, '..', '..');
/** 9 h du matin à Paris, un mardi : le petit-déjeuner est passé, le déjeuner est le prochain repas. */
const MAINTENANT = new Date('2026-12-08T09:00:00+01:00');
const CAPTURES = process.env.E2E_CAPTURES;

let serveurWeb: PreviewServer;
let adresse: string;
let navigateur: Navigateur;
let contexte: Contexte;
let page: Page;
let serveur: ServeurSimule;
const erreursPage: string[] = [];
let dinerAvant = '';
let dinerApres = '';

/** Les en-têtes que Vercel ajoute à toute page (vercel.json) : la CSP, entre autres, doit laisser l'appli marcher. */
function entetesVercel(): Record<string, string> {
  const config = JSON.parse(readFileSync(join(RACINE_DEPOT, 'vercel.json'), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  return Object.fromEntries((config.headers.find((h) => h.source === '/(.*)')?.headers ?? []).map((h) => [h.key, h.value]));
}

async function attendreQue(condition: () => boolean | Promise<boolean>, quoi: string, delaiMs = 10_000): Promise<void> {
  const fin = Date.now() + delaiMs;
  while (!(await condition())) {
    if (Date.now() > fin) throw new Error(`délai dépassé : ${quoi}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Capture de l'écran visible ; avec `vers`, après avoir fait défiler jusqu'au premier élément qui correspond. */
async function capture(nom: string, vers?: string): Promise<void> {
  if (!CAPTURES) return;
  await mkdir(CAPTURES, { recursive: true });
  if (vers) await page.evaluate((s) => document.querySelector(s)?.scrollIntoView(), vers);
  await page.screenshot({ path: join(CAPTURES, `${nom}.png`) });
  if (vers) await page.evaluate(() => window.scrollTo(0, 0));
}

const titre = (nom: string | RegExp) => page.getByRole('heading', { level: 1, name: nom });
/** L'appli s'ouvre sur Progrès : on passe à l'onglet Aujourd'hui. */
const ouvrirAujourdhui = async (): Promise<void> => {
  await page.getByRole('button', { name: "Aujourd'hui", exact: true }).click();
  await titre("Aujourd'hui").waitFor();
};
const nomRecette = (id: string): string => serveur.ref.recettes.find((r) => r.id === id)?.nom ?? id;
function repasDuJour(creneau: Creneau, date = serveur.aujourdhui()) {
  const r = serveur.etat?.jours.find((j) => j.date === date)?.plan.repas.find((m) => m.creneau === creneau);
  if (!r) throw new Error(`aucun ${creneau} le ${date} dans le plan simulé`);
  return r;
}
const moduleRepas = (nom: string) => page.getByRole('article', { name: nom, exact: false });

/** Longueur de la file des coches dans IndexedDB (idb-keyval : base keyval-store, magasin keyval). */
const fileDesCoches = (): Promise<number> => page.evaluate(() => new Promise<number>((ok, ko) => {
  const ouverture = indexedDB.open('keyval-store');
  ouverture.onerror = () => ko(ouverture.error);
  ouverture.onsuccess = () => {
    const base = ouverture.result;
    const lecture = base.transaction('keyval', 'readonly').objectStore('keyval').get('coches-file');
    lecture.onsuccess = () => { base.close(); ok(Array.isArray(lecture.result) ? lecture.result.length : 0); };
    lecture.onerror = () => ko(lecture.error);
  };
}));

async function horsLigne(oui: boolean): Promise<void> {
  serveur.horsLigne = oui;
  await contexte.setOffline(oui);
}

interface Mesure {
  largeurDefilee: number;
  largeurVisible: number;
  debordants: string[];
  boutonsTropPetits: string[];
  libellesCoupes: string[];
}

/** Débordement horizontal, cibles de moins de 44 px et libellés d'onglet coupés ou sur deux lignes, sur l'écran affiché. */
const mesurer = (): Promise<Mesure> => page.evaluate(() => {
  const racine = document.documentElement;
  const visible = (e: Element): boolean => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && e.closest('[hidden]') === null;
  };
  const nom = (e: Element): string => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40);
  const debordants = [...document.querySelectorAll('body *')]
    .filter((e) => visible(e) && e.getBoundingClientRect().right > racine.clientWidth + 0.5)
    .map((e) => `${e.tagName.toLowerCase()}.${e.className} « ${nom(e)} »`);
  // Boutons (pilules, onglets, boutons ronds) et lignes de la liste de courses : les cibles du pouce.
  const cibles = [...document.querySelectorAll('button, .courses__etiquette')].filter(visible);
  const boutonsTropPetits = cibles
    .filter((e) => e.getBoundingClientRect().height < 44 - 0.5)
    .map((e) => `« ${nom(e)} » ${e.getBoundingClientRect().height.toFixed(1)} px`);
  const libellesCoupes = [...document.querySelectorAll('.barre__libelle')]
    .filter((e) => e.scrollWidth > e.clientWidth + 0.5 || e.scrollHeight > e.clientHeight + 0.5
      || e.getBoundingClientRect().height > Number.parseFloat(getComputedStyle(e).lineHeight) * 1.5)
    .map((e) => `« ${nom(e)} » ${e.scrollWidth} > ${e.clientWidth}`);
  return { largeurDefilee: racine.scrollWidth, largeurVisible: racine.clientWidth, debordants, boutonsTropPetits, libellesCoupes };
});

function verifierMesure(ecran: string, m: Mesure): void {
  expect(m.largeurDefilee, `${ecran} : défilement horizontal (${m.debordants.join(' ; ')})`).toBeLessThanOrEqual(m.largeurVisible);
  expect(m.debordants, `${ecran} : éléments au-delà du bord`).toEqual([]);
  expect(m.boutonsTropPetits, `${ecran} : cibles de moins de 44 px`).toEqual([]);
  expect(m.libellesCoupes, `${ecran} : libellés d'onglet coupés ou sur deux lignes`).toEqual([]);
}

beforeAll(async () => {
  const donnees = lireEtValider(RACINE_DEPOT);
  serveur = new ServeurSimule(
    { ingredients: [...donnees.ings.values()], recettes: donnees.recettes, accompagnements: donnees.accompagnements },
    () => MAINTENANT, 'moi@exemple.fr',
  );
  serveurWeb = await preview({
    root: RACINE_APPLI, configFile: false, logLevel: 'warn',
    preview: { host: '127.0.0.1', port: 0, headers: entetesVercel() },
  });
  const local = serveurWeb.resolvedUrls?.local[0];
  if (!local) throw new Error('vite preview ne donne pas d\'adresse');
  adresse = local.replace(/\/$/, '');

  navigateur = await chromium.launch();
  contexte = await navigateur.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'light', serviceWorkers: 'allow',
  });
  await contexte.clock.setFixedTime(MAINTENANT);
  await contexte.route(`${URL_SUPABASE}/**`, (r) => serveur.repondre(r));
  page = await contexte.newPage();
  page.on('pageerror', (e) => erreursPage.push(`exception : ${e.message}`));
  page.on('console', (m) => {
    // Hors ligne, chaque requête échouée est notée par Chromium : c'est attendu. Le reste (CSP, exception) ne l'est pas.
    if (m.type() === 'error' && !/net::ERR_|Failed to fetch|Failed to load resource/.test(m.text())) erreursPage.push(m.text());
  });
}, 120_000);

afterAll(async () => {
  await navigateur?.close();
  await serveurWeb?.close();
});

describe('parcours de bout en bout, téléphone de 390 × 844, serveur simulé', () => {
  it('0. manifeste et icônes : nom, affichage autonome, couleurs de la charte, icônes 192, 512 et 180 (iOS)', async () => {
    const manifeste = await (await fetch(`${adresse}/manifest.webmanifest`)).json() as {
      name: string; display: string; background_color: string; theme_color: string; icons: { src: string; sizes: string; type: string }[];
    };
    expect(manifeste).toMatchObject({ name: 'Cuisine', display: 'standalone', background_color: '#FAF7F2', theme_color: '#2E5E3E' });
    const html = await (await fetch(`${adresse}/`)).text();
    const touche = /<link rel="apple-touch-icon"[^>]*href="([^"]+)"/.exec(html)?.[1];
    expect(touche, 'apple-touch-icon dans index.html').toBeDefined();
    const icones = [
      ...manifeste.icons.map((i) => ({ src: i.src, taille: Number(i.sizes.split('x')[0]), type: i.type })),
      { src: touche ?? '', taille: 180, type: 'image/png' },
    ];
    for (const taille of [192, 512]) expect(icones.some((i) => i.taille === taille), `icône ${taille}`).toBe(true);
    for (const i of icones) {
      const reponse = await fetch(new URL(i.src, `${adresse}/`));
      expect(reponse.status, i.src).toBe(200);
      const octets = Buffer.from(await reponse.arrayBuffer());
      expect(octets.subarray(1, 4).toString('latin1'), `${i.src} est un PNG`).toBe('PNG');
      expect([octets.readUInt32BE(16), octets.readUInt32BE(20)], `${i.src} : ${i.taille} × ${i.taille}`).toEqual([i.taille, i.taille]);
    }
  });

  it('1. connexion, profil absent, premier lancement, puis l\'écran du jour', async () => {
    await page.goto(adresse);
    await titre('Connexion').waitFor();
    await page.getByLabel('E-mail').fill('moi@exemple.fr');
    await page.getByLabel('Mot de passe').fill('un mot de passe solide');
    await page.getByRole('button', { name: 'Se connecter' }).click();

    await titre('Bienvenue').waitFor();
    expect(serveur.actions).toEqual(['assurer:409']);
    await page.getByRole('button', { name: "J'ai compris" }).click();
    for (const etape of ['Ton profil', 'Ton budget', 'Tes goûts', 'Ton temps', 'Ta cuisine', 'Tes heures']) {
      await titre(etape).waitFor();
      await page.getByRole('button', { name: 'Continuer' }).click();
    }
    await titre("Sur l'écran d'accueil").waitFor();
    await page.getByRole('button', { name: "C'est parti" }).click();

    await titre('Progrès').waitFor();
    await page.getByRole('heading', { level: 2, name: 'Fixe ton objectif' }).waitFor();
    await ouvrirAujourdhui();
    expect(serveur.actions).toEqual(['assurer:409', 'reglages:200']);
    expect(serveur.etat?.profil.budgetSemaineEur, 'budget courses de la semaine par défaut').toBe(70);
    const diner = repasDuJour('diner');
    dinerAvant = nomRecette(diner.recetteId);
    await moduleRepas(dinerAvant).waitFor();
    expect(await page.getByRole('article').count()).toBe(serveur.etat?.jours.find((j) => j.date === serveur.aujourdhui())?.plan.repas.length);
    await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor();
    await capture('1-aujourdhui');
  });

  it('2. « Autre chose » sur le dîner : un autre plat le remplace', async () => {
    await page.getByRole('button', { name: 'Autre chose pour le dîner' }).click();
    await attendreQue(() => serveur.actions.at(-1) === 'autre_chose:200', 'action autre_chose');
    dinerApres = nomRecette(repasDuJour('diner').recetteId);
    expect(dinerApres).not.toBe(dinerAvant);
    await moduleRepas(dinerApres).waitFor();
    expect(await moduleRepas(dinerAvant).count()).toBe(0);
  });

  it('3. fiche recette du nouveau dîner, puis retour au jour', async () => {
    await moduleRepas(dinerApres).getByRole('button', { name: dinerApres }).click();
    await page.getByRole('button', { name: 'Voir la recette' }).click();
    await titre(dinerApres).waitFor();
    await page.getByRole('heading', { level: 2, name: 'Ingrédients' }).waitFor();
    await page.getByRole('heading', { level: 2, name: 'Étapes' }).waitFor();
    expect(await page.getByRole('list', { name: 'Étapes' }).locator('li').count()).toBeGreaterThan(0);
    expect(await page.getByText(/≈\s\d/).count()).toBeGreaterThan(0);
    await capture('3-fiche');
    await page.getByRole('button', { name: 'Retour' }).click();
    await titre("Aujourd'hui").waitFor();
  });

  it('4. courses : cocher, hors ligne la liste reste lisible et la coche attend, au retour du réseau elle part', async () => {
    await page.getByRole('button', { name: 'Courses' }).click();
    await titre('Courses').waitFor();
    const cases = page.getByRole('checkbox');
    await cases.first().waitFor();
    const rayons = await page.getByRole('heading', { level: 2 }).allTextContents();
    expect(rayons.length).toBeGreaterThan(0);
    const listeId = serveur.etat?.listeOuverte?.id ?? '';
    expect(listeId).not.toBe('');
    // En-tête du budget : il compare une semaine de courses au budget de la semaine, donc seulement sur 7 jours
    // (la fenêtre par défaut du serveur une fois la Task 3 en place).
    const plage = serveur.etat?.listeOuverte;
    const septJours = plage ? ajouterJours(plage.du, 6) === plage.au : false;
    expect(await page.getByRole('region', { name: 'Budget de la semaine' }).count(), 'en-tête du budget de la semaine').toBe(septJours ? 1 : 0);

    await cases.nth(0).check();
    await attendreQue(() => serveur.coches.get(listeId)?.size === 1, 'première coche enregistrée sur le serveur');
    await attendreQue(async () => (await fileDesCoches()) === 0, 'file vide après envoi');

    await horsLigne(true);
    await page.getByText('Hors ligne', { exact: true }).waitFor();
    expect(await page.getByRole('heading', { level: 2 }).allTextContents()).toEqual(rayons);
    expect(await cases.nth(0).isChecked()).toBe(true);
    await cases.nth(1).check();
    expect(await cases.nth(1).isChecked()).toBe(true);
    await attendreQue(async () => (await fileDesCoches()) === 1, 'la coche hors ligne attend dans la file');
    expect(serveur.coches.get(listeId)?.size).toBe(1);
    await capture('4-courses-hors-ligne');

    await horsLigne(false);
    await attendreQue(() => serveur.coches.get(listeId)?.size === 2, 'la coche est envoyée au retour du réseau');
    await attendreQue(async () => (await fileDesCoches()) === 0, 'file vidée');
    await page.getByText('Hors ligne', { exact: true }).waitFor({ state: 'hidden' });
  });

  it('5. relancer l\'appli hors ligne : le dernier plan s\'affiche, sa recette et la liste restent consultables', async () => {
    // Le service worker contrôle la page : c'est lui qui servira l'appli sans réseau.
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15_000 });
    await horsLigne(true);
    try {
      await page.reload();
      // Le premier écran affiché : le titre du jour, jamais le message « Pas de réseau » avec « Réessayer ».
      const premier = page.locator('main h1, main [role="alert"]').first();
      await premier.waitFor();
      expect(await premier.textContent(), 'premier écran après la relance hors ligne').toBe('Progrès');
      await ouvrirAujourdhui();
      await moduleRepas(dinerApres).waitFor();
      await page.getByText('Hors ligne', { exact: true }).waitFor();
      await page.getByText(/Plan enregistré sur ton téléphone/).waitFor();
      expect(await page.getByRole('button', { name: 'Réessayer' }).count()).toBe(0);
      await capture('5-relance-hors-ligne');

      await moduleRepas(dinerApres).getByRole('button', { name: dinerApres }).click();
      await page.getByRole('button', { name: 'Voir la recette' }).click();
      await titre(dinerApres).waitFor();
      await page.getByRole('heading', { level: 2, name: 'Ingrédients' }).waitFor();
      await page.getByRole('button', { name: 'Courses' }).click();
      await titre('Courses').waitFor();
      await page.getByText(/Liste enregistrée sur ton téléphone/).waitFor();
      expect(await page.getByRole('checkbox').count()).toBeGreaterThan(1);
      await page.getByRole('button', { name: "Aujourd'hui", exact: true }).click();
    } finally {
      await horsLigne(false);
    }
  });

  it('6. police à 200 % et écran de 320 px : aucun défilement horizontal, cibles d\'au moins 44 px, onglets lisibles', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await titre("Aujourd'hui").waitFor();
    await moduleRepas(dinerApres).waitFor();
    verifierMesure('écran du jour', await mesurer());
    // Texte à 200 % sur 320 px : les repas passent sur une seule colonne (deux colonnes de 100 px coupent les mots).
    const largeurs = await page.evaluate(() => {
      const grille = document.querySelector('.grille-repas')?.getBoundingClientRect().width ?? 0;
      return [...document.querySelectorAll('.grille-repas > article')].map((a) => Math.round((a.getBoundingClientRect().width / grille) * 100));
    });
    expect(largeurs, 'largeur de chaque repas, en % de la grille').toEqual(largeurs.map(() => 100));
    await capture('6-aujourdhui-320-200');
    await capture('6-aujourdhui-320-200-repas', '.grille-repas');

    await moduleRepas(dinerApres).getByRole('button', { name: dinerApres }).click();
    await page.getByRole('button', { name: 'Voir la recette' }).waitFor();
    verifierMesure('feuille d\'actions', await mesurer());
    await page.getByRole('button', { name: 'Voir la recette' }).click();
    await titre(dinerApres).waitFor();
    verifierMesure('fiche recette', await mesurer());
    await capture('6-fiche-320-200');
    await capture('6-fiche-320-200-ingredients', '.fiche__lignes');

    await page.getByRole('button', { name: 'Courses' }).click();
    await page.getByRole('checkbox').first().waitFor();
    verifierMesure('courses', await mesurer());
    // Le nom d'un article garde au moins 60 % de la ligne : le prix passe dessous plutôt que de l'écraser.
    const nomsEcrases = await page.evaluate(() => [...document.querySelectorAll('.courses__ligne')]
      .map((l) => ({ nom: l.querySelector('.courses__nom'), ligne: l.getBoundingClientRect().width }))
      .filter(({ nom, ligne }) => nom !== null && nom.getBoundingClientRect().width < 0.6 * ligne)
      .map(({ nom }) => nom?.textContent ?? ''));
    expect(nomsEcrases, 'articles dont le nom est écrasé').toEqual([]);
    await capture('6-courses-320-200', '.courses__rayon');

    await page.getByRole('button', { name: 'Réglages' }).click();
    await titre('Réglages').waitFor();
    verifierMesure('réglages', await mesurer());
    await capture('6-reglages-320-200-repartition', '.reglages__grille');
    // Mes données : les deux écrans de « Tout supprimer » (refermés sans rien supprimer), puis la page À propos.
    await page.getByRole('button', { name: 'Tout supprimer' }).click();
    await page.getByRole('dialog', { name: 'Tout supprimer ?' }).waitFor();
    verifierMesure('tout supprimer, premier écran', await mesurer());
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByLabel(/tape SUPPRIMER/).waitFor();
    verifierMesure('tout supprimer, second écran', await mesurer());
    await capture('6-tout-supprimer-320-200');
    await page.getByRole('button', { name: 'Annuler' }).click();
    await page.getByRole('button', { name: 'À propos' }).click();
    await titre('À propos').waitFor();
    verifierMesure('à propos', await mesurer());
    await capture('6-a-propos-320-200');
    await page.getByRole('button', { name: 'Retour' }).click();
    await titre('Réglages').waitFor();

    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    await titre('Recettes').waitFor();
    await page.getByRole('list', { name: 'Recettes' }).getByRole('article').first().waitFor();
    verifierMesure('recettes', await mesurer());
    await page.getByRole('button', { name: 'Filtres' }).click();
    await page.getByRole('combobox', { name: 'Type de repas' }).waitFor();
    verifierMesure('recettes, filtres ouverts', await mesurer());
    await capture('6-recettes-320-200');
    await page.getByRole('list', { name: 'Recettes' }).getByRole('heading', { level: 2 }).first().getByRole('button').click();
    await page.getByRole('button', { name: 'Ajouter aux favoris' }).waitFor();
    verifierMesure('fiche de la bibliothèque', await mesurer());
    await page.getByRole('button', { name: 'Retour' }).click();
    await titre('Recettes').waitFor();
    await page.getByRole('button', { name: "Aujourd'hui", exact: true }).click();
    await titre("Aujourd'hui").waitFor();
  });

  it('7. notification du matin : le service worker demande son affichage, son lien ouvre le jour, même hors ligne', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await ouvrirAujourdhui();
    // Le Chromium sans interface refuse toute autorisation de notification (`Notification.permission` reste
    // « denied », même après grantPermissions) : dans le vrai service worker construit, `showNotification` est
    // remplacé par un enregistreur. L'affichage réel se vérifie sur l'iPhone (docs/verifications-iphone.md).
    const travailleur = contexte.serviceWorkers().find((w) => w.url() === `${adresse}/sw.js`);
    if (!travailleur) throw new Error('service worker introuvable');
    await travailleur.evaluate(() => {
      const sw = globalThis as unknown as { registration: Record<string, unknown>; notificationsE2e: unknown[] };
      sw.notificationsE2e = [];
      sw.registration.showNotification = async (titre: string, o: { body: string; tag: string; data: { url: string } }) => {
        sw.notificationsE2e.push({ titre, corps: o.body, url: o.data.url, tag: o.tag });
      };
    });
    const cdp = await contexte.newCDPSession(page);
    let enregistrement: string | undefined;
    cdp.on('ServiceWorker.workerRegistrationUpdated', (p) => {
      const r = (p.registrations as { registrationId: string; scopeURL: string; isDeleted: boolean }[]).find((x) => !x.isDeleted);
      if (r) enregistrement = r.registrationId;
    });
    await cdp.send('ServiceWorker.enable');
    await attendreQue(() => enregistrement !== undefined, 'enregistrement du service worker');

    // Ce qu'envoie la tâche du matin du serveur (http.ts) : le résumé du jour et le lien vers ce jour.
    const demain = ajouterJours(serveur.aujourdhui(), 1);
    const message = { ...resumeDuJour(serveur.etat?.jours.find((j) => j.date === demain), serveur.ref), url: `/?jour=${demain}` };
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: adresse, registrationId: enregistrement, data: JSON.stringify(message) });
    let affichees: unknown[] = [];
    await attendreQue(async () => {
      affichees = await travailleur.evaluate(() => (globalThis as unknown as { notificationsE2e: unknown[] }).notificationsE2e);
      return affichees.length > 0;
    }, 'notification affichée par le service worker');
    expect(affichees).toEqual([{ titre: message.titre, corps: message.corps, url: message.url, tag: 'plan-du-jour' }]);
    // Une session CDP restée ouverte avec le domaine ServiceWorker fait perdre à Chromium l'émulation hors ligne de
    // `navigator.onLine` après chaque navigation : on la ferme.
    await cdp.detach();

    // Le tapotement mène à `/?jour=…` (testé unitairement) : cette adresse ouvre le jour, même sans réseau.
    await horsLigne(true);
    try {
      await page.goto(`${adresse}${message.url}`);
      const jour = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
        .format(new Date(`${demain}T00:00:00Z`));
      await titre(jour.charAt(0).toLocaleUpperCase('fr-FR') + jour.slice(1)).waitFor();
    } finally {
      await horsLigne(false);
    }
  });

  it('8. le matin, sans réseau, jeton d\'accès expiré dans la nuit : l\'écran du jour en moins de 2 s', async () => {
    // Le jeton gardé a expiré : supabase-js essaie de rafraîchir la session sans réseau (des dizaines de secondes de
    // réessais). L'appli ne doit attendre ni ces réessais ni `getSession()` : le dernier plan s'affiche aussitôt.
    await page.goto(adresse); // le cas 7 a laissé l'appli sur le jour du lendemain
    await titre('Progrès').waitFor();
    await page.evaluate((expire) => {
      const s = JSON.parse(localStorage.getItem('cuisine-session') ?? 'null') as Record<string, unknown> | null;
      if (!s) throw new Error('aucune session gardée');
      localStorage.setItem('cuisine-session', JSON.stringify({ ...s, expires_at: expire }));
    }, Math.floor(MAINTENANT.getTime() / 1000) - 3600);
    await horsLigne(true);
    const debut = Date.now();
    await page.reload();
    await titre('Progrès').waitFor({ timeout: 2_000 });
    await page.getByRole('button', { name: "Aujourd'hui", exact: true }).click();
    await titre("Aujourd'hui").waitFor({ timeout: 2_000 });
    await moduleRepas(dinerApres).waitFor({ timeout: 2_000 });
    await page.getByText(/Plan enregistré sur ton téléphone/).waitFor({ timeout: 2_000 });
    const duree = Date.now() - debut;
    expect(duree, 'écran du jour affiché (ms), hors ligne, jeton expiré').toBeLessThan(2_000);
    expect(await page.getByRole('button', { name: 'Réessayer' }).count()).toBe(0);
    expect(await titre('Connexion').count()).toBe(0);
    await capture('8-matin-hors-ligne-jeton-expire');
  });

  it('9. retour du réseau avec ce jeton expiré : dès que supabase-js rafraîchit la session, le plan est redemandé', async () => {
    // Sans réseau, supabase-js réessaie de rafraîchir la session (30 s au plus), puis garde l'échec 60 s pour ce jeton
    // de rafraîchissement : pendant ce temps, getSession() renvoie cet échec sans requête. L'horloge de la page est
    // figée : on l'avance pour clore les réessais, puis pour passer ces 60 s, et `fastForward` déclenche les minuteries.
    const tentatives: number[] = [];
    page.on('request', (r) => { if (r.url().includes('/auth/v1/token')) tentatives.push(Date.now()); });
    const t = (s: number) => new Date(MAINTENANT.getTime() + s * 1000);
    try {
      await contexte.clock.setFixedTime(t(40));
      await contexte.clock.fastForward(30_000); // fin de la pause en cours : dernier essai, puis abandon
      await attendreQue(() => tentatives.length > 0 && Date.now() - (tentatives.at(-1) ?? 0) > 1_000, 'fin des réessais de rafraîchissement');
      const actions = serveur.actions.length;
      const essais = tentatives.length;

      // Retour du réseau : `online` relance le chargement, qui échoue aussitôt (échec gardé, aucune requête).
      await horsLigne(false);
      await page.getByText('Hors ligne', { exact: true }).waitFor({ state: 'hidden' });
      await new Promise((r) => setTimeout(r, 500));
      expect(tentatives.length, 'aucun rafraîchissement pendant les 60 s').toBe(essais);
      expect(serveur.actions.length, 'aucun appel sans session valide').toBe(actions);
      expect(await page.getByText(/Plan enregistré sur ton téléphone/).count()).toBe(1);

      // Les 60 s passées, supabase-js rafraîchit la session à son tour suivant (toutes les 30 s) : TOKEN_REFRESHED.
      await contexte.clock.setFixedTime(t(120));
      await contexte.clock.fastForward(30_000);
      await attendreQue(() => tentatives.length > essais, 'rafraîchissement de la session par supabase-js');
      await attendreQue(() => serveur.actions.length > actions, 'plan redemandé après le rafraîchissement de la session');
      expect(tentatives.length, 'un seul rafraîchissement').toBe(essais + 1);
      expect(serveur.actions.slice(actions)).toEqual(['assurer:200']);
      await page.getByText(/Plan enregistré sur ton téléphone/).waitFor({ state: 'hidden' });
      await moduleRepas(dinerApres).waitFor();
      await capture('9-retour-du-reseau');
    } finally {
      await horsLigne(false);
    }
  });

  it('10. recettes : chercher sans accents, ajouter aux favoris, exclure (le dîner change), puis « Ne plus exclure »', async () => {
    const sansAccents = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLocaleUpperCase('fr-FR');
    const retours = () => (serveur.etat?.retours ?? []).map((r) => `${r.type}:${r.recetteId}`);
    const id = repasDuJour('diner').recetteId;
    const nom = nomRecette(id);
    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    await titre('Recettes').waitFor();
    await page.getByRole('searchbox', { name: 'Chercher une recette' }).fill(sansAccents(nom.split(/[ ,]+/).slice(0, 2).join(' ')));
    const liste = page.getByRole('list', { name: 'Recettes' });
    await liste.getByRole('button', { name: nom, exact: true }).click();
    await titre(nom).waitFor();
    await page.getByText('Portion de base').waitFor();

    await page.getByRole('button', { name: 'Ajouter aux favoris' }).click();
    await page.getByRole('button', { name: 'Retirer des favoris' }).waitFor();
    expect(retours().at(-1)).toBe(`favori:${id}`);

    await page.getByRole('button', { name: 'Exclure', exact: true }).click();
    const feuille = page.getByRole('dialog', { name: 'Exclure cette recette ?' });
    await feuille.getByRole('button', { name: 'Exclure', exact: true }).click();
    await titre('Recettes').waitFor();
    await page.getByText(`« ${nom} » ne sera plus proposée.`, { exact: false }).waitFor();
    expect(retours().slice(-2)).toEqual([`favori:${id}`, `exclusion:${id}`]);
    expect(await liste.getByRole('button', { name: nom, exact: true }).count()).toBe(0);
    await capture('10-recettes-exclusion');

    // L'exclusion recalcule les jours à venir : le dîner du jour n'est plus cette recette.
    await page.getByRole('button', { name: "Aujourd'hui", exact: true }).click();
    await titre("Aujourd'hui").waitFor();
    const nouveau = nomRecette(repasDuJour('diner').recetteId);
    expect(nouveau).not.toBe(nom);
    await moduleRepas(nouveau).waitFor();
    expect(await moduleRepas(nom).count()).toBe(0);

    // Relue depuis `retour` à la réouverture de l'onglet : elle est dans « Exclues », d'où elle revient.
    await page.getByRole('button', { name: 'Recettes', exact: true }).click();
    await page.getByRole('button', { name: 'Exclues' }).click();
    await liste.getByRole('button', { name: nom, exact: true }).waitFor();
    await page.getByRole('button', { name: `Ne plus exclure ${nom}` }).click();
    await page.getByText('Elle pourra revenir dans tes prochains repas.', { exact: false }).waitFor();
    expect(retours().at(-1)).toBe(`retrait_exclusion:${id}`);
    expect(await liste.getByRole('button', { name: nom, exact: true }).count()).toBe(0);
    // Le retrait ne recalcule aucun jour : le dîner du jour reste celui choisi après l'exclusion.
    expect(nomRecette(repasDuJour('diner').recetteId)).toBe(nouveau);
    await page.getByRole('button', { name: "Aujourd'hui", exact: true }).click();
    await titre("Aujourd'hui").waitFor();
  });

  it('10 bis. prix : corriger le prix d\'un article recalcule la liste (coches gardées), Réglages › Prix corrigés le rétablit', async () => {
    const prixDe = (id: string): number | undefined => serveur.etat?.prixUtilisateur[id];
    const appelsCourses = () => serveur.actions.filter((a) => a === 'courses:200').length;
    await page.getByRole('button', { name: 'Courses' }).click();
    await titre('Courses').waitFor();
    await page.getByRole('button', { name: /corriger le prix de/ }).first().waitFor();
    const nom = await page.locator('.prix__article .courses__nom').first().textContent() ?? '';
    const ing = serveur.ref.ingredients.find((i) => i.nom === nom);
    if (!ing) throw new Error(`ingrédient introuvable : ${nom}`);
    const bouton = page.getByRole('button', { name: `corriger le prix de ${nom}`, exact: false }).first();
    const avant = await bouton.textContent();
    const cochees = await page.getByRole('checkbox', { checked: true }).count();
    expect(cochees, 'des coches posées au cas 4').toBeGreaterThan(0);
    const appels = appelsCourses();

    await bouton.click();
    const feuille = page.getByRole('dialog', { name: 'Je le paie plutôt…' });
    await feuille.getByText('Vaut pour tes listes de courses et tes prochains repas.').waitFor();
    const nouveau = Math.min(999.99, Math.round(ing.prix * 300) / 100);
    await feuille.getByLabel(/^Prix en €/).fill(nouveau.toFixed(2).replace('.', ','));
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await attendreQue(() => prixDe(ing.id) === nouveau, 'prix corrigé enregistré dans prix_utilisateur');
    await page.getByText('Prix enregistré : ta liste est recalculée.').waitFor();
    await attendreQue(() => appelsCourses() > appels, 'liste redemandée après la correction');
    await attendreQue(async () => (await bouton.textContent()) !== avant, 'coût de l\'article recalculé');
    expect(await page.getByRole('checkbox', { checked: true }).count(), 'coches gardées').toBe(cochees);
    await capture('10bis-courses-prix-corrige');

    // Texte à 200 % sur 320 px : la feuille, la liste et la section des Réglages restent lisibles.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    try {
      verifierMesure('courses avec prix touchables', await mesurer());
      await bouton.click();
      await feuille.getByRole('button', { name: 'Revenir au prix par défaut' }).waitFor();
      verifierMesure('feuille « Je le paie plutôt… »', await mesurer());
      await capture('10bis-feuille-prix-320-200');
      await feuille.getByRole('button', { name: 'Annuler' }).click();

      await page.getByRole('button', { name: 'Réglages' }).click();
      const section = page.getByRole('region', { name: 'Prix corrigés' });
      await section.getByText(nom, { exact: true }).waitFor();
      await section.getByText(/par défaut ≈/).waitFor();
      verifierMesure('réglages, prix corrigés', await mesurer());
      await capture('10bis-prix-corriges-320-200', '.prix__liste');
      await section.getByRole('button', { name: `Revenir au prix par défaut : ${nom}` }).click();
      await page.getByText(`Prix par défaut rétabli pour ${nom}.`).waitFor();
      expect(prixDe(ing.id)).toBeUndefined();
      await section.getByText(/Aucun prix corrigé/).waitFor();
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload(); // retire la police à 200 %
    }
    await titre('Progrès').waitFor();
  });

  it('11. aucune erreur dans la page (CSP comprise), aucune requête inattendue vers Supabase', () => {
    expect(erreursPage).toEqual([]);
    expect(serveur.anomalies).toEqual([]);
  });
});
