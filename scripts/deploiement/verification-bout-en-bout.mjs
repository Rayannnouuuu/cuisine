// Vérification de bout en bout du déploiement, menée depuis la base (pg_net), par l'API de gestion.
// Usage : SUPABASE_ACCESS_TOKEN=… NODE_USE_ENV_PROXY=1 node scripts/deploiement/verification-bout-en-bout.mjs
// Ne pas lancer une fois le vrai compte créé : le compte de test serait refusé (compte unique).
// N'affiche jamais de jeton : seulement des statuts HTTP et des extraits de corps de réponse sans secret.
// Crée un compte de test jetable, qui est supprimé à la fin (étape O), même en cas d'erreur.
// Chaque étape est comparée au statut attendu (OK / ÉCART) ; code de sortie 1 au moindre écart.
import { randomBytes, randomUUID } from 'node:crypto';

import { REF as ref, sql } from './api.mjs';
import { PROFIL_A, PREFS_A } from './profil-test.mjs';
const URL_PROJET = `https://${ref}.supabase.co`;
const FONCTION = `${URL_PROJET}/functions/v1/cuisine`;
const PUBLIABLE = 'sb_publishable_N_KBArrAWnJ4A5HuUZYhkw_AEWmCvZJ';
const saisie = { profil: PROFIL_A, preferences: PREFS_A };
saisie.reglages = {
  fuseau: 'Europe/Paris', horizonJours: 4, heureNotification: '07:30',
  heuresRepas: { petit_dejeuner: '07:30', dejeuner: '12:30', collation: '16:30', diner: '19:30' },
  notificationsActives: true,
};
const DOLLAR = String.fromCharCode(36);
const BALISE = `${DOLLAR}lit${DOLLAR}`;
const lit = (s) => `${BALISE}${s}${BALISE}`;

const attendre = (ms) => new Promise((res) => setTimeout(res, ms));
async function reponse(id) {
  for (let i = 0; i < 40; i++) {
    const [r] = await sql(`select status_code, error_msg, left(content, 400) as debut from net._http_response where id = ${id}`);
    if (r) return r;
    await attendre(1500);
  }
  throw new Error(`pas de réponse pg_net pour ${id}`);
}
async function post(url, corps, entetes) {
  const [{ id }] = await sql(`select net.http_post(url := ${lit(url)}, body := ${lit(JSON.stringify(corps))}::jsonb, headers := ${entetes}, timeout_milliseconds := 30000) as id`);
  return reponse(id);
}
const entetesUtilisateur = (idJeton) => `jsonb_build_object('Content-Type','application/json','apikey',${lit(PUBLIABLE)},'Authorization','Bearer ' || (select content::jsonb->>'access_token' from net._http_response where id = ${idJeton}))`;
const ecarts = [];
function verifie(titre, ok) {
  console.log(`${titre} : ${ok ? 'OK' : 'ÉCART'}`);
  if (!ok) ecarts.push(titre);
}
// `attendus` : statuts HTTP acceptés ; `extra` : condition supplémentaire sur la réponse.
function montre(titre, r, attendus, extra = () => true) {
  console.log(
    `${titre} → ${r.status_code}${r.error_msg ? ' ' + r.error_msg : ''} ${String(r.debut ?? '').replace(/"access_token":"[^"]+"/g, '"access_token":"…"').slice(0, 220)}`,
  );
  verifie(`${titre} (attendu ${attendus.join('/')})`, attendus.includes(r.status_code) && extra(r));
}

const motDePasse = randomBytes(18).toString('base64url');
const idTest = randomUUID();
const courriel = 'test-deploiement@cuisine.invalid';

// A. Sans jeton ni Authorization : refus.
montre('A sans authentification', await post(FONCTION, { action: 'assurer' }, `'{"Content-Type":"application/json"}'::jsonb`), [401]);
// B. Mauvais jeton de tâches : refus.
montre('B mauvais jeton tâches', await post(FONCTION, { action: 'nuit' }, `'{"Content-Type":"application/json","x-jeton-taches":"mauvais"}'::jsonb`), [401]);
// C. Compte de test jetable, puis jeton utilisateur par l'API Auth.
await sql(`insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', '${idTest}', 'authenticated', 'authenticated', '${courriel}', extensions.crypt(${lit(motDePasse)}, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), '${idTest}', '${idTest}', jsonb_build_object('sub', '${idTest}', 'email', '${courriel}', 'email_verified', true), 'email', now(), now(), now());`);
console.log('C compte de test créé');
const appel = (corps) => post(FONCTION, corps, entetesUtilisateur(idJeton));
let idJeton;
let jt;
try {
  [{ id: idJeton }] = await sql(`select net.http_post(url := ${lit(URL_PROJET + '/auth/v1/token?grant_type=password')}, body := ${lit(JSON.stringify({ email: courriel, password: motDePasse }))}::jsonb, headers := jsonb_build_object('Content-Type','application/json','apikey',${lit(PUBLIABLE)})) as id`);
  jt = await reponse(idJeton);
  montre('C jeton utilisateur', jt, [200]);
  if (jt.status_code !== 200) throw new Error('connexion du compte de test impossible');
  montre('D assurer avant réglages', await appel({ action: 'assurer' }), [409]);
  montre('E réglages (profil A)', await appel({ action: 'reglages', ...saisie }), [200]);
  const [etat] = await sql(`select (select count(*) from public.plan_jour where utilisateur_id = '${idTest}') as jours, (select version from public.profil where utilisateur_id = '${idTest}') as version, (select min(date)::text from public.plan_jour where utilisateur_id = '${idTest}') as premier`);
  console.log(`E état stocké : ${JSON.stringify(etat)}`);
  const demain = (await sql(`select (min(date) + 1)::text as d from public.plan_jour where utilisateur_id = '${idTest}'`))[0].d;
  montre('F autre_chose (dîner de demain)', await appel({ action: 'autre_chose', date: demain, creneau: 'diner' }), [200]);
  montre('G date passée', await appel({ action: 'autre_chose', date: '2026-01-01', creneau: 'diner' }), [409]);
  montre('H kcal négatives', await appel({ action: 'statut', date: demain, creneau: 'dejeuner', statut: 'mange_ailleurs', kcal: -5 }), [400]);
  // I. Double tapotement : deux actions simultanées.
  const [{ a, b }] = await sql(`select net.http_post(url := ${lit(FONCTION)}, body := ${lit(JSON.stringify({ action: 'regenerer', date: demain }))}::jsonb, headers := ${entetesUtilisateur(idJeton)}, timeout_milliseconds := 30000) as a, net.http_post(url := ${lit(FONCTION)}, body := ${lit(JSON.stringify({ action: 'autre_chose', date: demain, creneau: 'dejeuner' }))}::jsonb, headers := ${entetesUtilisateur(idJeton)}, timeout_milliseconds := 30000) as b`);
  montre('I simultané 1', await reponse(a), [200]);
  const i2 = await reponse(b);
  montre('I simultané 2', i2, [200, 409], (r) => r.status_code === 200 || /conflit/.test(r.debut ?? ''));
  montre('J courses', await appel({ action: 'courses' }), [200]);
  // K, L. Tâches planifiées : passage de nuit et du matin avec le jeton du coffre-fort.
  const [{ id: idNuit }] = await sql(`select prive.appeler_fonction('nuit') as id`);
  montre('K nuit (jeton Vault)', await reponse(idNuit), [200]);
  const [{ id: idMatin }] = await sql(`select prive.appeler_fonction('matin') as id`);
  montre('L matin (aucun abonnement)', await reponse(idMatin), [200]);
  const [cles] = await sql(`select (select count(*) from vault.secrets where name in ('vapid_publique','vapid_privee')) as cles_vapid, (select count(*) from public.plan_jour where utilisateur_id = '${idTest}') as jours, (select version from public.profil where utilisateur_id = '${idTest}') as version`);
  console.log(`K/L état : ${JSON.stringify(cles)}`);
  montre('M clé publique VAPID (PostgREST, utilisateur)', await post(`${URL_PROJET}/rest/v1/rpc/cle_publique_vapid`, {}, entetesUtilisateur(idJeton)), [200]);
  montre('N export (PostgREST, utilisateur)', await post(`${URL_PROJET}/rest/v1/rpc/exporter_donnees`, {}, entetesUtilisateur(idJeton)), [200]);
} finally {
  // O. Suppression complète par l'utilisateur de test lui-même, puis filet de sécurité et contrôle.
  if (jt?.status_code === 200) {
    try {
      montre('O supprimer_mes_donnees', await post(`${URL_PROJET}/rest/v1/rpc/supprimer_mes_donnees`, {}, entetesUtilisateur(idJeton)), [204]);
    } catch (e) {
      verifie('O supprimer_mes_donnees (appel impossible)', false);
      console.log(`O erreur : ${String(e.message).slice(0, 120)}`);
    }
  }
  const [compte] = await sql(`select count(*) as n from auth.users where id = '${idTest}'`);
  if (Number(compte.n) > 0) {
    await sql(`delete from auth.users where id = '${idTest}'`);
    console.log('O compte de test retiré par le filet de sécurité');
  }
  const [reste] = await sql(`select (select count(*) from auth.users) as comptes, (select count(*) from public.profil) + (select count(*) from public.plan_jour) + (select count(*) from public.preparation) + (select count(*) from public.retour) + (select count(*) from public.liste_courses) + (select count(*) from public.article_coche) + (select count(*) from public.abonnement_push) + (select count(*) from public.prix_utilisateur) as lignes_utilisateur`);
  console.log(`O après nettoyage : ${JSON.stringify(reste)}`);
  verifie('O après nettoyage : 0 compte (attendu 0)', Number(reste.comptes) === 0);
  verifie('O après nettoyage : 0 ligne utilisateur (attendu 0)', Number(reste.lignes_utilisateur) === 0);
  if (ecarts.length > 0) {
    console.log(`${ecarts.length} écart(s) : ${ecarts.join(' ; ')}`);
    process.exitCode = 1;
  }
}
