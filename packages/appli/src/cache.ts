/**
 * Hors connexion : le dernier plan reçu du serveur (`dernierEtat`), le cache de la dernière liste de courses et des
 * coches (IndexedDB), et la file d'envoi des coches.
 *
 * La file garde chaque coche / décoche dans l'ordre où elle a été faite (cocher puis décocher donne « décoché » une
 * fois la file vidée), survit à la fermeture de l'appli, et ne perd une opération qu'une fois le serveur l'ayant
 * acceptée. Le vidage s'arrête à la première erreur : l'ordre ne saute jamais une opération.
 */
import { del, get, set } from 'idb-keyval';
import { useEffect } from 'react';
import type { VueProgres } from '@cuisine/core';
import type { ReponseCourses, ReponsePlan } from './api.ts';
import { supabase } from './supabase.ts';
import type { SuiviJour } from './types.ts';

export interface OperationCoche { id: number; listeId: string; ingredientId: string; coche: boolean }
export type EnvoiCoche = (operation: OperationCoche) => Promise<void>;

const CLE_FILE = 'coches-file';
const CLE_LISTE = 'courses-liste';
const CLE_COCHES = 'courses-coches';
const CLE_ETAT = 'dernier-etat';

/** Un seul accès à la file à la fois (lecture, modification, écriture), pour qu'aucune opération ne s'écrase. */
let verrou: Promise<unknown> = Promise.resolve();
function exclusif<T>(travail: () => Promise<T>): Promise<T> {
  const r = verrou.then(travail, travail);
  verrou = r.catch(() => undefined);
  return r;
}

const estOperation = (x: unknown): x is OperationCoche => {
  const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  return typeof o.id === 'number' && typeof o.listeId === 'string' && typeof o.ingredientId === 'string' && typeof o.coche === 'boolean';
};

async function lireBrute(): Promise<OperationCoche[]> {
  try {
    const f = await get<unknown>(CLE_FILE);
    return Array.isArray(f) ? f.filter(estOperation) : [];
  } catch {
    return []; // IndexedDB indisponible : file vide (les coches restent à l'écran, jamais de plantage)
  }
}

/** Opérations en attente, de la plus ancienne à la plus récente. */
export const lireFile = (): Promise<OperationCoche[]> => exclusif(lireBrute);

/** Ajoute une coche (`coche: true`) ou une décoche à la fin de la file. Rejette si IndexedDB refuse d'écrire. */
export function mettreEnFileCoche(listeId: string, ingredientId: string, coche: boolean): Promise<void> {
  return exclusif(async () => {
    const file = await lireBrute();
    const id = file.reduce((m, o) => Math.max(m, o.id), 0) + 1;
    await set(CLE_FILE, [...file, { id, listeId, ingredientId, coche }]);
  });
}

/**
 * Vide la file (« Tout supprimer », données du compte effacées) : sous le verrou, pour qu'un vidage en cours ne la
 * réécrive pas avec ce qu'il avait lu avant. Ne lève jamais.
 */
export const oublierFileCoches = (): Promise<void> =>
  exclusif(async () => {
    try {
      await del(CLE_FILE);
    } catch {
      // IndexedDB indisponible : rien à effacer
    }
  });

/** Retire une opération envoyée. `false` si IndexedDB refuse d'écrire : le vidage s'arrête alors (sinon il renverrait
 * la même opération en boucle) ; elle repartira au prochain vidage, l'envoi est idempotent (upsert, delete). */
const retirer = (id: number): Promise<boolean> =>
  exclusif(async () => {
    const file = await lireBrute();
    try {
      await set(CLE_FILE, file.filter((o) => o.id !== id));
      return true;
    } catch {
      return false;
    }
  });

let vidage: Promise<number> | null = null;
let relancer = false;

/**
 * Envoie les opérations dans l'ordre, une par une ; une opération réussie sort de la file, la première erreur arrête
 * le vidage. Renvoie le nombre d'opérations envoyées. Un vidage déjà en cours est rejoint (jamais deux envois de la
 * même opération) : il relit la file avant chaque envoi et prend donc aussi les coches ajoutées entre-temps.
 */
export function viderFileCoches(envoyer: EnvoiCoche): Promise<number> {
  if (vidage) {
    relancer = true;
    return vidage;
  }
  vidage = (async () => {
    let envoyees = 0;
    try {
      do {
        relancer = false;
        for (;;) {
          const prochaine = (await lireFile())[0];
          if (!prochaine) break;
          try {
            await envoyer(prochaine);
          } catch {
            return envoyees;
          }
          envoyees += 1;
          if (!(await retirer(prochaine.id))) return envoyees;
        }
      } while (relancer);
      return envoyees;
    } finally {
      vidage = null;
    }
  })();
  return vidage;
}

/**
 * Envoi d'une opération à Supabase (RLS : le propriétaire peut écrire dans `article_coche`). Une coche est un upsert
 * (`liste_id`, `ingredient_id`), une décoche un delete. Une liste qui n'existe plus (23503) ferait bloquer la file
 * pour toujours : l'opération est abandonnée.
 */
export const envoyerCoche: EnvoiCoche = async (o) => {
  const { error } = o.coche
    ? await supabase.from('article_coche').upsert({ liste_id: o.listeId, ingredient_id: o.ingredientId }, { onConflict: 'liste_id,ingredient_id' })
    : await supabase.from('article_coche').delete().eq('liste_id', o.listeId).eq('ingredient_id', o.ingredientId);
  if (error && error.code !== '23503') throw new Error(error.message);
};

/**
 * Vide la file maintenant, puis à chaque événement `online`. Renvoie la fonction d'arrêt. App peut l'appeler au
 * démarrage ; l'écran Courses le fait lui-même quand il est ouvert.
 */
export function surveillerFile(surVide?: () => void): () => void {
  const vider = () => void viderFileCoches(envoyerCoche).then((n) => { if (n > 0) surVide?.(); });
  vider();
  window.addEventListener('online', vider);
  return () => window.removeEventListener('online', vider);
}

/** Vidage au démarrage et au retour du réseau, tant que le composant est monté. */
export function useVidageFile(surVide?: () => void): void {
  useEffect(() => surveillerFile(surVide), [surVide]);
}

// ---------------------------------------------------------------- Cache de la liste et des coches

interface EntreeListe { le: number; reponse: ReponseCourses }
interface EntreeCoches { listeId: string; ingredientIds: string[] }

export async function ecrireCacheListe(reponse: ReponseCourses): Promise<void> {
  try {
    await set(CLE_LISTE, { le: Date.now(), reponse } satisfies EntreeListe);
  } catch {
    // le cache est un confort
  }
}

export async function lireCacheListe(): Promise<ReponseCourses | undefined> {
  try {
    const e = await get<EntreeListe>(CLE_LISTE);
    return e && typeof e.reponse === 'object' && e.reponse !== null && Array.isArray(e.reponse.liste?.lignes) ? e.reponse : undefined;
  } catch {
    return undefined;
  }
}

export async function ecrireCacheCoches(listeId: string, ingredientIds: readonly string[]): Promise<void> {
  try {
    await set(CLE_COCHES, { listeId, ingredientIds: [...ingredientIds] } satisfies EntreeCoches);
  } catch {
    // idem
  }
}

/** Coches gardées pour cette liste ; vide si le cache est celui d'une autre liste. */
export async function lireCacheCoches(listeId: string): Promise<string[]> {
  try {
    const e = await get<EntreeCoches>(CLE_COCHES);
    return e && e.listeId === listeId && Array.isArray(e.ingredientIds) ? e.ingredientIds : [];
  } catch {
    return [];
  }
}

/** Oublie la liste et les coches gardées (après « Courses faites »). */
export async function oublierCacheCourses(): Promise<void> {
  try {
    await del(CLE_LISTE);
    await del(CLE_COCHES);
  } catch {
    // idem
  }
}

// ---------------------------------------------------------------- Dernier état (dernier plan reçu du serveur)

/** Le dernier plan reçu (`assurer` ou une action) et l'instant où il a été gardé (ms depuis l'époque). */
export interface DernierEtat { le: number; plan: ReponsePlan }

const chaines = (x: unknown): boolean => Array.isArray(x) && x.every((v) => typeof v === 'string');
const estJour = (x: unknown): boolean => {
  const j = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  const p = typeof j.plan === 'object' && j.plan !== null ? (j.plan as Record<string, unknown>) : {};
  return typeof j.date === 'string' && Array.isArray(p.repas) && typeof p.cibles === 'object' && p.cibles !== null
    && typeof j.ajustements === 'object' && j.ajustements !== null;
};
const objet = (x: unknown): Record<string, unknown> | undefined =>
  typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined;
const nombres = (o: Record<string, unknown>, ...cles: string[]): boolean => cles.every((k) => typeof o[k] === 'number' && Number.isFinite(o[k]));
const listes = (o: Record<string, unknown>, ...cles: string[]): boolean => cles.every((k) => Array.isArray(o[k]));
const estSuivi = (x: unknown): x is SuiviJour => {
  const o = objet(x);
  return o !== undefined && typeof o.aujourdhui === 'string' && listes(o, 'fringales', 'ecarts') && nombres(o, 'objectifProteinesG');
};
/** Vérifie seulement ce que l'écran lit en premier : un champ de détail manquant ne doit pas faire jeter le plan. */
const estProgres = (x: unknown): x is VueProgres => {
  const o = objet(x);
  return o !== undefined && typeof o.aujourdhui === 'string' && nombres(o, 'cibleKcal', 'plancherKcal', 'poidsActuelKg')
    && listes(o, 'pesees', 'tendance', 'ajustements', 'optionsRythme') && (o.objectif === null || objet(o.objectif) !== undefined)
    && objet(o.bilanEnCours) !== undefined && (o.bilanPrecedent === null || objet(o.bilanPrecedent) !== undefined);
};
/** Un `suivi` ou un `progres` de forme inattendue est écarté ; le plan, lui, reste. */
const lirePlan = (x: unknown): ReponsePlan | undefined => {
  const p = objet(x);
  if (!p || !Array.isArray(p.jours) || !p.jours.every(estJour) || !chaines(p.avertissements) || !chaines(p.achatsEnPlus)) return undefined;
  const { suivi, progres, ...base } = p;
  return {
    ...(base as unknown as ReponsePlan),
    ...(estSuivi(suivi) ? { suivi } : {}), ...(estProgres(progres) ? { progres } : {}),
  };
};

/** Garde le plan reçu, horodaté : il s'affichera à la prochaine ouverture, même sans réseau. */
export async function ecrireDernierEtat(plan: ReponsePlan): Promise<void> {
  try {
    await set(CLE_ETAT, { le: Date.now(), plan } satisfies DernierEtat);
  } catch {
    // le cache est un confort : l'écran a déjà son plan
  }
}

/** Le dernier plan gardé ; undefined s'il n'y en a pas, s'il a une forme inattendue ou si IndexedDB manque. */
export async function lireDernierEtat(): Promise<DernierEtat | undefined> {
  try {
    const e = await get<unknown>(CLE_ETAT);
    const o = typeof e === 'object' && e !== null ? (e as Record<string, unknown>) : {};
    const plan = lirePlan(o.plan);
    return typeof o.le === 'number' && Number.isFinite(o.le) && plan ? { le: o.le, plan } : undefined;
  } catch {
    return undefined;
  }
}

/** Oublie le plan gardé (profil absent sur le serveur : ce plan n'a plus de sens). */
export async function oublierDernierEtat(): Promise<void> {
  try {
    await del(CLE_ETAT);
  } catch {
    // idem
  }
}
