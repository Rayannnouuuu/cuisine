// Fonction serveur unique `cuisine` (Supabase Edge Functions, Deno).
// Seul fichier du dépôt qui touche à `Deno` ; tout le reste n'utilise que des API web.
import { creerGestionnaire, depotPostgrest, reponseJson } from '@cuisine/serveur';
import type { Depot, Reference } from '@cuisine/serveur';

/** Le minimum de Deno utilisé ici, déclaré pour que tsc passe sans les types Deno. */
declare const Deno: {
  serve(gestionnaire: (req: Request) => Response | Promise<Response>): unknown;
  env: { get(nom: string): string | undefined };
};

const DUREE_CACHE_REFERENCE_MS = 10 * 60 * 1000;

/** Entrée `default` d'un objet JSON de clés (SUPABASE_PUBLISHABLE_KEYS, SUPABASE_SECRET_KEYS). */
function cleParDefaut(nom: string): string | undefined {
  try {
    const cles = JSON.parse(Deno.env.get(nom) ?? '') as unknown;
    const cle = typeof cles === 'object' && cles !== null ? (cles as Record<string, unknown>).default : undefined;
    return typeof cle === 'string' && cle !== '' ? cle : undefined;
  } catch {
    return undefined;
  }
}

const config = {
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') || undefined,
  SUPABASE_PUBLISHABLE_KEYS: cleParDefaut('SUPABASE_PUBLISHABLE_KEYS'),
  SUPABASE_SECRET_KEYS: cleParDefaut('SUPABASE_SECRET_KEYS'),
};

let cache: { reference: Reference; expire: number } | undefined;

/** Référence gardée 10 minutes dans le module ; seule une référence effectivement chargée est gardée. */
function avecCache(depot: Depot): Depot {
  return {
    ...depot,
    async chargerReference() {
      if (cache && cache.expire > Date.now()) return cache.reference;
      const reference = await depot.chargerReference();
      cache = { reference, expire: Date.now() + DUREE_CACHE_REFERENCE_MS };
      return reference;
    },
  };
}

const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEYS: publiable, SUPABASE_SECRET_KEYS: secrete } = config;

if (url === undefined || publiable === undefined || secrete === undefined) {
  // Seuls les noms sont renvoyés, jamais une valeur.
  const manquantes = Object.entries(config).filter(([, v]) => v === undefined).map(([nom]) => nom);
  console.error(`cuisine : configuration incomplète (${manquantes.join(', ')})`);
  Deno.serve(() => reponseJson(500, { erreur: 'configuration_incomplete', manquantes }));
} else {
  Deno.serve(creerGestionnaire({
    maintenant: () => new Date(),
    graine: () => crypto.getRandomValues(new Uint32Array(1))[0]!,
    depotUtilisateur: (jwt) => avecCache(depotPostgrest({ url, apikey: publiable, jwt })),
    depotService: () => avecCache(depotPostgrest({ url, apikey: secrete })),
    sujetVapid: url,
    journal: (message) => console.error(`cuisine : ${message}`),
  }));
}
