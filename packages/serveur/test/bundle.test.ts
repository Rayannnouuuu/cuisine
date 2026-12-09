import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transform } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { genererClesVapid } from '../src/push.ts';
import { etatVide, referenceReelle } from './donnees.ts';

const racine = fileURLToPath(new URL('../../../', import.meta.url));
const URL_PROJET = 'https://projet.exemple.test';
const PUBLIABLE = 'sb_publishable_bundle';
const SECRETE = 'sb_secret_bundle';
const ENV_COMPLET: Record<string, string> = {
  SUPABASE_URL: URL_PROJET,
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: PUBLIABLE }),
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRETE }),
};

type Gestionnaire = (req: Request) => Response | Promise<Response>;
interface Appel { url: string; entetes: Headers; corps: unknown }

let dossier: string;
let fichier: string;
let code: string;
let env: Record<string, string> = {};
let gestionnaire: Gestionnaire | undefined;
const appels: Appel[] = [];
const fetchOriginal = globalThis.fetch;
const globale = globalThis as unknown as { Deno?: unknown; fetch: typeof fetch };

const json = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status, headers: { 'Content-Type': 'application/json' } });
/** Réponses par défaut : 401 pour charger_etat, refus du jeton de tâches, référence vide. */
const ROUTES_DEFAUT: Record<string, () => Response> = {
  [`${URL_PROJET}/rest/v1/rpc/charger_etat`]: () => json({ code: 'PGRST301', message: 'JWT expired' }, 401),
  [`${URL_PROJET}/rest/v1/rpc/taches_verifier`]: () => json(false),
  [`${URL_PROJET}/rest/v1/rpc/charger_reference`]: () => json({ ingredients: [], recettes: [], accompagnements: [] }),
};
let routes = ROUTES_DEFAUT;

/** Faux fetch : PostgREST et service push simulés selon `routes`. */
async function fauxFetch(entree: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(entree);
  const brut = init?.body;
  appels.push({ url, entetes: new Headers(init?.headers), corps: typeof brut === 'string' ? JSON.parse(brut) : brut });
  return routes[url]?.() ?? json({ message: 'inattendu' }, 500);
}

let instance = 0;
/** Charge une nouvelle instance du bundle avec l'environnement donné et renvoie le gestionnaire passé à Deno.serve. */
async function charger(e: Record<string, string>): Promise<Gestionnaire> {
  env = e;
  gestionnaire = undefined;
  await import(/* @vite-ignore */ `${pathToFileURL(fichier).href}?instance=${++instance}`);
  expect(gestionnaire, 'Deno.serve appelé au chargement').toBeTypeOf('function');
  return gestionnaire!;
}

const post = (corps: unknown, entetes: Record<string, string>) =>
  new Request(`${URL_PROJET}/functions/v1/cuisine`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...entetes }, body: JSON.stringify(corps),
  });

beforeAll(() => {
  dossier = mkdtempSync(join(tmpdir(), 'cuisine-bundle-'));
  execFileSync(join(racine, 'node_modules/.bin/tsx'), [join(racine, 'scripts/construire-fonctions.ts'), '--sortie', dossier], {
    cwd: racine, stdio: 'pipe',
  });
  fichier = join(dossier, 'cuisine', 'index.ts');
  code = readFileSync(fichier, 'utf8');
  globale.Deno = {
    serve(h: Gestionnaire) { gestionnaire = h; },
    env: { get: (nom: string) => env[nom] },
  };
  globale.fetch = fauxFetch as typeof fetch;
}, 120_000);

afterAll(() => {
  globale.fetch = fetchOriginal;
  delete globale.Deno;
  rmSync(dossier, { recursive: true, force: true });
});

describe('fichier produit', () => {
  it('bannière, aucun import restant, TypeScript valide (Deno le lit comme .ts)', async () => {
    expect(code.startsWith('// @ts-nocheck\n// Généré par scripts/construire-fonctions.ts — ne pas modifier.\n')).toBe(true);
    // Ni `import … from`, ni `import(…)` : le mot n'apparaît que dans `crypto.subtle.importKey`.
    expect(code).not.toMatch(/(?<![.\w$])import\s*[\w{*"'`(]/);
    expect(code).toContain('.importKey(');
    expect(code).not.toContain('node:');
    await expect(transform(code, { loader: 'ts', format: 'esm' })).resolves.toBeDefined();
  });
});

describe('fonction sous un Deno simulé', () => {
  it('OPTIONS → 204 avec CORS', async () => {
    const h = await charger(ENV_COMPLET);
    const r = await h(new Request(`${URL_PROJET}/functions/v1/cuisine`, { method: 'OPTIONS' }));
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('POST assurer avec un jeton refusé par PostgREST (401 sur rpc/charger_etat) → 401', async () => {
    const h = await charger(ENV_COMPLET);
    appels.length = 0;
    const r = await h(post({ action: 'assurer' }, { Authorization: 'Bearer jeton-utilisateur' }));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ erreur: 'non_authentifie' });
    const etat = appels.find((a) => a.url === `${URL_PROJET}/rest/v1/rpc/charger_etat`)!;
    expect(etat).toBeDefined();
    expect(etat.entetes.get('apikey')).toBe(PUBLIABLE);
    expect(etat.entetes.get('Authorization')).toBe('Bearer jeton-utilisateur');
    expect(etat.corps).not.toHaveProperty('p_utilisateur');
  });

  it('jeton de tâches : clé secrète sans Authorization, faux jeton → 401', async () => {
    const h = await charger(ENV_COMPLET);
    appels.length = 0;
    const r = await h(post({ action: 'nuit' }, { 'x-jeton-taches': 'faux' }));
    expect(r.status).toBe(401);
    expect(appels.map((a) => a.url)).toEqual([`${URL_PROJET}/rest/v1/rpc/taches_verifier`]);
    expect(appels[0]!.entetes.get('apikey')).toBe(SECRETE);
    expect(appels[0]!.entetes.has('Authorization')).toBe(false);
    expect(appels[0]!.corps).toEqual({ p_jeton: 'faux' });
  });

  it('matin : plan, chiffrement et envoi Web Push par le code empaqueté, clé secrète sans Authorization', async () => {
    const U = '00000000-0000-0000-0000-00000000000a';
    const cles = await genererClesVapid();
    const paire = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const b64 = (o: Uint8Array) => Buffer.from(o).toString('base64url');
    const abonnement = {
      endpoint: 'https://push.exemple.test/abo',
      p256dh: b64(new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey))),
      auth: b64(crypto.getRandomValues(new Uint8Array(16))),
    };
    const rpc = (f: string) => `${URL_PROJET}/rest/v1/rpc/${f}`;
    routes = {
      [rpc('taches_verifier')]: () => json(true),
      [rpc('taches_notifications_dues')]: () => json([{ utilisateur_id: U, date_locale: '2026-12-07' }]),
      [rpc('charger_reference')]: () => json(referenceReelle()),
      [rpc('taches_cles_vapid')]: () => json(cles),
      [rpc('charger_etat')]: () => json(etatVide()),
      [rpc('enregistrer_etat')]: () => json({ version: 1, listeId: null }),
      [rpc('taches_abonnements')]: () => json([abonnement]),
      [abonnement.endpoint]: () => new Response(null, { status: 201 }),
      [rpc('taches_marquer_notifie')]: () => new Response(null, { status: 204 }),
    };
    try {
      const h = await charger(ENV_COMPLET);
      appels.length = 0;
      const r = await h(post({ action: 'matin' }, { 'x-jeton-taches': 'bon' }));
      expect(await r.json()).toEqual({ traites: 1, erreurs: 0 });
      expect(r.status).toBe(200);
    } finally {
      routes = ROUTES_DEFAUT;
    }
    const envoi = appels.find((a) => a.url === abonnement.endpoint)!;
    expect(envoi.entetes.get('Authorization')).toMatch(new RegExp(`^vapid t=.+, k=${cles.publique}$`));
    expect(envoi.entetes.get('Content-Encoding')).toBe('aes128gcm');
    expect((envoi.corps as Uint8Array).byteLength).toBeGreaterThan(0);
    const ecritures = appels.find((a) => a.url.endsWith('/rpc/enregistrer_etat'))!.corps as { p_utilisateur: string; p_ecritures: { jours: unknown[] } };
    expect(ecritures.p_utilisateur).toBe(U);
    expect(ecritures.p_ecritures.jours).toHaveLength(7);
    for (const a of appels.filter((x) => x.url.startsWith(URL_PROJET))) {
      expect(a.entetes.get('apikey'), a.url).toBe(SECRETE);
      expect(a.entetes.has('Authorization'), a.url).toBe(false);
    }
  });

  it('sans SUPABASE_SECRET_KEYS → 500 configuration_incomplete, sans aucune valeur', async () => {
    const { SUPABASE_SECRET_KEYS: _absente, ...partiel } = ENV_COMPLET;
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = await charger(partiel);
    expect(journal.mock.calls.map((c) => c.join(' '))).toEqual(['cuisine : configuration incomplète (SUPABASE_SECRET_KEYS)']);
    journal.mockRestore();
    appels.length = 0;
    for (const req of [post({ action: 'assurer' }, { Authorization: 'Bearer jeton' }), new Request(URL_PROJET, { method: 'OPTIONS' })]) {
      const r = await h(req);
      const texte = await r.text();
      expect(r.status).toBe(500);
      expect(JSON.parse(texte)).toEqual({ erreur: 'configuration_incomplete', manquantes: ['SUPABASE_SECRET_KEYS'] });
      expect(texte).not.toContain(PUBLIABLE);
      expect(texte).not.toContain(URL_PROJET);
      expect(r.headers.get('access-control-allow-origin')).toBe('*');
    }
    expect(appels).toEqual([]);
  });

  it('clés illisibles ou sans entrée default : comptées comme manquantes', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    const h = await charger({ ...ENV_COMPLET, SUPABASE_PUBLISHABLE_KEYS: '{pas du json', SUPABASE_SECRET_KEYS: '{"autre":"x"}', SUPABASE_URL: '' });
    const r = await h(post({ action: 'assurer' }, { Authorization: 'Bearer jeton' }));
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({
      erreur: 'configuration_incomplete',
      manquantes: ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_SECRET_KEYS'],
    });
  });
});
