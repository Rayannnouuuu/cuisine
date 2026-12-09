/**
 * Mes données (cahier §10, critère 12) : export complet en JSON (`exporter_donnees`) et suppression complète
 * (`supprimer_mes_donnees`, qui efface aussi le compte), suivie de l'effacement de tout ce que l'appli garde sur le
 * téléphone. Les deux exigent le réseau : sans lui, `ErreurApi(0, 'hors_ligne')` et rien n'est touché.
 */
import { clear } from 'idb-keyval';
import { ErreurApi } from './api.ts';
import { oublierFileCoches } from './cache.ts';
import { sansReseau } from './reseau.ts';
import { supabase } from './supabase.ts';

/**
 * Appelle une RPC sans argument et rend ses données. Le téléphone se sait hors ligne, ou la requête n'aboutit pas
 * (statut 0, rejet) : `hors_ligne`. Erreur de la base : `ErreurApi(statut, 'echec_serveur', [message])`.
 */
async function appelerRpc(nom: 'exporter_donnees' | 'supprimer_mes_donnees'): Promise<unknown> {
  if (sansReseau()) throw new ErreurApi(0, 'hors_ligne');
  let r: { data: unknown; error: { message: string } | null; status: number };
  try {
    r = await supabase.rpc(nom);
  } catch {
    throw new ErreurApi(0, 'hors_ligne');
  }
  if (r.error) throw r.status === 0 ? new ErreurApi(0, 'hors_ligne') : new ErreurApi(r.status, 'echec_serveur', [r.error.message]);
  return r.data;
}

/** Toutes les données du compte (profil, plans, préparations, avis, prix corrigés, listes, abonnements), en JSON indenté. */
export async function exporterDonnees(): Promise<Blob> {
  const donnees = await appelerRpc('exporter_donnees');
  return new Blob([JSON.stringify(donnees, null, 2)], { type: 'application/json' });
}

/** Lien de téléchargement temporaire, retiré aussitôt ; l'adresse du fichier est libérée une minute plus tard. */
function telecharger(b: Blob, nom: string): void {
  const url = URL.createObjectURL(b);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nom;
  lien.hidden = true;
  document.body.append(lien);
  lien.click();
  lien.remove();
  // Libérée tout de suite, l'adresse peut manquer au téléchargement qui démarre (Safari).
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Propose le fichier `cuisine-donnees-<aujourdhui>.json` : par la feuille de partage d'iOS quand le navigateur sait
 * partager un fichier (Enregistrer dans Fichiers, AirDrop, Mail…), sinon par un téléchargement. Feuille fermée sans
 * rien choisir : rien de plus. Partage refusé (le geste est trop ancien après l'appel au serveur) : téléchargement.
 */
export async function partagerExport(b: Blob, aujourdhui: string): Promise<'partage' | 'telechargement'> {
  const nom = `cuisine-donnees-${aujourdhui}.json`;
  const fichier = new File([b], nom, { type: 'application/json' });
  const donnees: ShareData = { files: [fichier] };
  if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare(donnees)) {
    try {
      await navigator.share(donnees);
      return 'partage';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'partage';
    }
  }
  telecharger(b, nom);
  return 'telechargement';
}

/**
 * Efface ce que l'appli garde sur le téléphone : la file des coches (sous son verrou), puis tout le magasin
 * IndexedDB de l'appli (dernier plan, liste et coches de courses, référence, affichage du profil, favoris et
 * exclusions, et tout cache ajouté depuis). Ne lève jamais : les données du serveur sont déjà effacées.
 */
async function effacerDonneesLocales(): Promise<void> {
  await oublierFileCoches();
  try {
    await clear();
  } catch {
    // IndexedDB indisponible : rien à effacer
  }
}

/**
 * Supprime le compte et toutes ses données sur le serveur, puis tout ce que l'appli garde sur le téléphone, puis la
 * session de cet appareil (`SIGNED_OUT` : l'appli revient à la connexion). Hors ligne ou en échec : rejet, et rien
 * n'est effacé sur le téléphone.
 */
export async function supprimerToutesMesDonnees(): Promise<void> {
  await appelerRpc('supprimer_mes_donnees');
  await effacerDonneesLocales();
  // `local` : la session est retirée sans dépendre du réseau ; celles du serveur ont disparu avec le compte.
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // la suppression est faite ; une session restée en place sera refusée par le serveur à la prochaine ouverture
  }
}
