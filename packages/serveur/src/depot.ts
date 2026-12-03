import type { Ecritures, EtatUtilisateur, Reference } from './etat.ts';
import type { AbonnementPush, ClesVapid } from './push.ts';

/** Accès à la base : les fonctions SQL (RPC) de l'état, de la référence et des tâches planifiées. */
export interface Depot {
  chargerReference(): Promise<Reference>;
  chargerEtat(du: string, au: string, utilisateur?: string): Promise<EtatUtilisateur | null>;
  enregistrer(e: Ecritures, utilisateur?: string): Promise<{ version: number; listeId: string | null }>;
  verifierJetonTaches(jeton: string): Promise<boolean>;
  utilisateurs(): Promise<string[]>;
  notificationsDues(maintenant: Date): Promise<{ utilisateur: string; date: string }[]>;
  marquerNotifie(utilisateur: string, date: string): Promise<void>;
  abonnements(utilisateur: string): Promise<AbonnementPush[]>;
  supprimerAbonnement(utilisateur: string, endpoint: string): Promise<void>;
  clesVapid(): Promise<ClesVapid | null>;
  enregistrerClesVapid(c: ClesVapid): Promise<boolean>;
}

/** Jeton refusé (HTTP 401) ou `non_authentifie` / `acces_refuse` levés par le SQL. */
export class ErreurAuth extends Error {
  override name = 'ErreurAuth';
}
/** Version périmée (`conflit`) : l'action est rejouée sur l'état à jour. */
export class ErreurConflit extends Error {
  override name = 'ErreurConflit';
}
/** Toute autre erreur de la base. Le message ne cite jamais le corps de la réponse ni une clé. */
export class ErreurDepot extends Error {
  override name = 'ErreurDepot';
}

const CODE_SQL = /^[a-z_]{1,40}$/;
const CODE_POSTGREST = /^[A-Z0-9]{1,10}$/;

function lireJson(texte: string, fonction: string): unknown {
  if (texte.trim() === '') return null;
  try {
    return JSON.parse(texte) as unknown;
  } catch {
    throw new ErreurDepot(`rpc ${fonction} : réponse illisible`);
  }
}

/** Erreur à partir d'une réponse non 2xx de PostgREST (`raise exception 'xxx'` → 400, `{ code: 'P0001', message: 'xxx' }`). */
function erreurDe(fonction: string, status: number, texte: string): Error {
  if (status === 401) return new ErreurAuth(`rpc ${fonction} : HTTP 401`);
  let corps: unknown = null;
  try {
    corps = JSON.parse(texte);
  } catch { /* corps non JSON (passerelle) : erreur générique */ }
  const o = typeof corps === 'object' && corps !== null ? corps as Record<string, unknown> : {};
  const message = typeof o.message === 'string' ? o.message : '';
  if (message === 'conflit') return new ErreurConflit(`rpc ${fonction} : conflit`);
  if (message === 'non_authentifie' || message === 'acces_refuse') return new ErreurAuth(`rpc ${fonction} : ${message}`);
  // Seuls des identifiants sûrs passent dans le message : le code PostgREST/SQL et nos propres codes d'erreur SQL.
  const code = typeof o.code === 'string' && CODE_POSTGREST.test(o.code) ? ` ${o.code}` : '';
  const raison = CODE_SQL.test(message) ? ` ${message}` : '';
  return new ErreurDepot(`rpc ${fonction} : HTTP ${status}${code}${raison}`);
}

const liste = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** Une ligne d'un `setof` scalaire : la valeur, ou la seule colonne si PostgREST renvoie un objet. */
const scalaire = (x: unknown): unknown =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.values(x)[0] : x;

/**
 * Dépôt PostgREST : POST {url}/rest/v1/rpc/<fonction>, arguments nommés p_*.
 * Avec `jwt` : appel au nom de l'utilisateur (clé publiable + Authorization), la RLS s'applique.
 * Sans `jwt` : clé secrète dans `apikey` seulement (ce n'est pas un JWT), pour les tâches.
 */
export function depotPostgrest(o: { url: string; apikey: string; jwt?: string; fetchImpl?: typeof fetch }): Depot {
  const base = `${o.url.replace(/\/+$/, '')}/rest/v1/rpc/`;
  const entetes: Record<string, string> = { apikey: o.apikey, 'Content-Type': 'application/json', Accept: 'application/json' };
  if (o.jwt !== undefined) entetes.Authorization = `Bearer ${o.jwt}`;

  async function rpc(fonction: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const corps = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
    let reponse: Response;
    try {
      reponse = await (o.fetchImpl ?? fetch)(base + fonction, { method: 'POST', headers: entetes, body: JSON.stringify(corps) });
    } catch {
      throw new ErreurDepot(`rpc ${fonction} : réseau`);
    }
    const texte = await reponse.text().catch(() => '');
    if (!reponse.ok) throw erreurDe(fonction, reponse.status, texte);
    return lireJson(texte, fonction);
  }

  return {
    chargerReference: async () => (await rpc('charger_reference')) as Reference,
    chargerEtat: async (du, au, utilisateur) =>
      ((await rpc('charger_etat', { p_du: du, p_au: au, p_utilisateur: utilisateur })) ?? null) as EtatUtilisateur | null,
    enregistrer: async (e, utilisateur) => {
      const r = (await rpc('enregistrer_etat', { p_ecritures: e, p_utilisateur: utilisateur })) as Record<string, unknown> | null;
      if (!r || typeof r.version !== 'number') throw new ErreurDepot('rpc enregistrer_etat : réponse inattendue');
      return { version: r.version, listeId: typeof r.listeId === 'string' ? r.listeId : null };
    },
    verifierJetonTaches: async (jeton) => (await rpc('taches_verifier', { p_jeton: jeton })) === true,
    utilisateurs: async () => liste(await rpc('taches_utilisateurs')).map(scalaire).filter((u): u is string => typeof u === 'string'),
    notificationsDues: async (maintenant) =>
      liste(await rpc('taches_notifications_dues', { p_maintenant: maintenant.toISOString() })).map((x) => {
        const l = x as Record<string, unknown>;
        return { utilisateur: String(l.utilisateur_id), date: String(l.date_locale).slice(0, 10) };
      }),
    marquerNotifie: async (utilisateur, date) => {
      await rpc('taches_marquer_notifie', { p_utilisateur: utilisateur, p_date: date });
    },
    abonnements: async (utilisateur) => liste(await rpc('taches_abonnements', { p_utilisateur: utilisateur })) as AbonnementPush[],
    supprimerAbonnement: async (utilisateur, endpoint) => {
      await rpc('taches_supprimer_abonnement', { p_utilisateur: utilisateur, p_endpoint: endpoint });
    },
    clesVapid: async () => {
      const c = (await rpc('taches_cles_vapid')) as Record<string, unknown> | null;
      return c && typeof c.publique === 'string' && typeof c.privee === 'string' ? { publique: c.publique, privee: c.privee } : null;
    },
    enregistrerClesVapid: async (c) => (await rpc('taches_enregistrer_cles_vapid', { p_publique: c.publique, p_privee: c.privee })) === true,
  };
}
