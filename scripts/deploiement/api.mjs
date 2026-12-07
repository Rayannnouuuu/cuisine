// Petit client de l'API de gestion Supabase, partagé par les scripts de déploiement.
// Le jeton d'accès personnel est lu dans la variable d'environnement SUPABASE_ACCESS_TOKEN : jamais dans un fichier du dépôt.
// Derrière le proxy de l'environnement cloud, lancer node avec NODE_USE_ENV_PROXY=1 (et NODE_EXTRA_CA_CERTS si besoin).

export const REF = process.env.SUPABASE_PROJECT_REF ?? 'zqkiwacqihwqjsobofij';
const API = 'https://api.supabase.com/v1';

function jeton() {
  const j = process.env.SUPABASE_ACCESS_TOKEN;
  if (!j) {
    console.error('SUPABASE_ACCESS_TOKEN manquant (jeton d\'accès personnel Supabase).');
    process.exit(2);
  }
  return j.trim();
}

/** Extrait le seul champ `message` d'une erreur de l'API : le corps brut pourrait citer la requête (mot de passe, jeton). */
function messageErreur(corps) {
  try {
    const m = JSON.parse(corps)?.message;
    return typeof m === 'string' ? ` : ${m.slice(0, 200)}` : '';
  } catch {
    return '';
  }
}

/** Exécute une requête SQL (rôle postgres) et renvoie les lignes. */
export async function sql(query) {
  const r = await fetch(`${API}/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`SQL ${r.status}${messageErreur(t)}`);
  return JSON.parse(t);
}

/** Applique une migration et l'inscrit dans l'historique du projet. */
export async function migration(name, query) {
  const r = await fetch(`${API}/projects/${REF}/database/migrations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, name }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`migration ${name} : ${r.status}${messageErreur(t)}`);
  return t;
}

/** Liste les migrations déjà appliquées sur le projet. */
export async function migrationsAppliquees() {
  const r = await fetch(`${API}/projects/${REF}/database/migrations`, { headers: { Authorization: `Bearer ${jeton()}` } });
  if (!r.ok) throw new Error(`liste des migrations : ${r.status}`);
  return JSON.parse(await r.text());
}
