import { ajouterJours, ecartJours } from './dates.ts';
import { CRENEAUX_PRINCIPAUX } from './types.ts';
import type { Creneau, ModeleGout, Preferences, Recette, RepasPlanifie } from './types.ts';

const actif = (m: RepasPlanifie): boolean => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive';

/** Règle 1 au petit-déjeuner et à la collation : jours avant de revoir le même plat, au plus le seuil normal. */
export const VARIETE_PETITS_JOURS = 3;

/**
 * Invariant des jours consécutifs : vrai si `recetteId` figure parmi les repas actifs de `repas` la veille ou le
 * lendemain de `date` (et `date` même si `jourMeme`), cuisson ou reste, à n'importe quel créneau. Un repas mangé
 * ailleurs ou désactivé ne compte pas (rien n'a été cuisiné).
 */
export function memePlatJourVoisin(
  recetteId: string, date: string, repas: readonly RepasPlanifie[], jourMeme = false,
): boolean {
  const jours = [ajouterJours(date, -1), ajouterJours(date, 1), ...(jourMeme ? [date] : [])];
  return repas.some((m) => m.recetteId === recetteId && actif(m) && jours.includes(m.date));
}

/**
 * Vrai si planifier `r` au créneau `c` du jour `date` enfreint une règle de variété (§5.5).
 *
 * Contrat : évalue uniquement des candidats de NOUVELLE cuisson. Les portions de restes
 * (origine 'reste') d'une cuisson existante sont exemptées de variété (§5.5) et placées par
 * le planificateur d'horizon sans appeler cette fonction : ne jamais lui passer un candidat reste.
 * Les restes déjà présents dans `deja` comptent comme des repas pour les règles 3 et 4
 * face à un nouveau candidat. Pour réévaluer un créneau, l'appelant retire d'abord le repas
 * actuel de ce créneau de `deja`.
 *
 * Règle 1 (même plat trop proche) : `varieteJours`, ou `varieteJoursFavori` pour un favori, au déjeuner et au dîner ;
 * au petit-déjeuner et à la collation, min(VARIETE_PETITS_JOURS, ce seuil) : un même paquet de flocons sert la
 * semaine, mais pas le même plat plusieurs jours d'affilée. Seuls comptent les repas cuisinés actifs (un repas mangé
 * ailleurs ou désactivé n'a pas été cuisiné).
 *
 * `deja` ne regarde qu'en arrière (repas datés après `date` ignorés). `futurs` porte les repas déjà
 * planifiés STRICTEMENT après `date` : la règle 1 vaut aussi vers l'avant (même plat cuisiné moins de
 * `seuil` jours après). La règle 3 vers l'avant passe par le `lendemain` du planificateur.
 *
 * Règle 4 (cuisine) : ne porte que sur les repas principaux (déjeuner, dîner). Les « plats » du §5.5
 * sont ceux qui ont une identité culinaire ; les petits-déjeuners et collations, presque tous
 * « française », bloqueraient sinon tout plat français chaque jour. Un petit-déjeuner ou une
 * collation ne la déclenche jamais, et leurs cuisines ne comptent pas. Avec deux créneaux principaux
 * seulement, elle ne peut en pratique pas se déclencher ; elle est gardée par fidélité au §5.5.
 */
export function violeVariete(
  r: Recette, c: Creneau, date: string, deja: readonly RepasPlanifie[],
  recettes: ReadonlyMap<string, Recette>, p: Preferences, g: ModeleGout, futurs: readonly RepasPlanifie[] = [],
): boolean {
  // 1. même plat trop proche, avant ou après (les restes d'une même cuisson sont exemptés)
  const normal = g.favoris.includes(r.id) ? p.varieteJoursFavori : p.varieteJours;
  const seuil = CRENEAUX_PRINCIPAUX.includes(c) ? normal : Math.min(VARIETE_PETITS_JOURS, normal);
  if (deja.some((m) => m.recetteId === r.id && m.origine === 'cuisine' && actif(m)
    && m.date <= date && ecartJours(m.date, date) < seuil)) return true;
  if (futurs.some((m) => m.recetteId === r.id && m.origine === 'cuisine' && actif(m)
    && m.date > date && ecartJours(date, m.date) < seuil)) return true;

  // 2. recette écartée temporairement
  const jusquAu = g.ecarteesJusquAu[r.id];
  if (jusquAu !== undefined && jusquAu > date) return true;

  // 3. même protéine principale à deux repas principaux consécutifs
  if (CRENEAUX_PRINCIPAUX.includes(c)) {
    const [dPrec, cPrec]: [string, Creneau] = c === 'dejeuner' ? [ajouterJours(date, -1), 'diner'] : [date, 'dejeuner'];
    const prec = deja.find((m) => m.date === dPrec && m.creneau === cPrec && actif(m));
    const rPrec = prec ? recettes.get(prec.recetteId) : undefined;
    if (rPrec && rPrec.proteinePrincipale === r.proteinePrincipale) return true;
  }

  // 4. au plus deux plats d'une même cuisine par jour, parmi les repas principaux
  if (!CRENEAUX_PRINCIPAUX.includes(c)) return false;
  const memeCuisine = deja.filter((m) => m.date === date && m.creneau !== c && CRENEAUX_PRINCIPAUX.includes(m.creneau)
    && actif(m) && recettes.get(m.recetteId)?.cuisine === r.cuisine).length;
  return memeCuisine >= 2;
}
