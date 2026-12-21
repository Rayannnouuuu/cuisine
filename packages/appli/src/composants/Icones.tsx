/**
 * Icônes dessinées (la charte exclut les emoji) : trait de 1,8 à 2, extrémités arrondies, couleur du texte.
 * Toujours décoratives (aria-hidden) : le libellé du bouton ou du lien porte le sens.
 */
import type { ReactNode } from 'react';

interface Proprietes { taille?: number; epaisseur?: number }

function Icone({ taille = 20, epaisseur = 1.8, children }: Proprietes & { children: ReactNode }) {
  return (
    <svg
      width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={epaisseur}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      {children}
    </svg>
  );
}

/** Onglet « Progrès » : une courbe qui descend vers un repère. */
export const IconeProgres = (p: Proprietes) => (
  <Icone {...p}><path d="M4 6.5l5 4.5 4-3 7 8" /><path d="M4 20h16" /></Icone>
);

/** Onglet « Aujourd'hui » : deux cercles concentriques. */
export const IconeAujourdhui = (p: Proprietes) => (
  <Icone {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /></Icone>
);

/** Onglet « Recettes » : un livre ouvert. */
export const IconeRecettes = (p: Proprietes) => (
  <Icone {...p}>
    <path d="M12 6.8C10 5.3 7.2 4.8 4 5.2v12.6c3.2-.4 6 .1 8 1.6 2-1.5 4.8-2 8-1.6V5.2c-3.2-.4-6 .1-8 1.6z" /><path d="M12 6.8v12.6" />
  </Icone>
);

/** Favori : un cœur, plein quand la recette est en favori. */
export const IconeFavori = ({ plein = false, ...p }: Proprietes & { plein?: boolean }) => (
  <Icone {...p}>
    <path d="M12 19.5s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7.5 2.4c0 5.5-7.5 10.1-7.5 10.1z" fill={plein ? 'currentColor' : 'none'} />
  </Icone>
);

/** Onglet « Courses » : un sac. */
export const IconeCourses = (p: Proprietes) => (
  <Icone {...p}><path d="M5 8h14l-1.2 12H6.2L5 8z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></Icone>
);

/** Onglet « Réglages » : trois curseurs. */
export const IconeReglages = (p: Proprietes) => (
  <Icone {...p}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" />
  </Icone>
);

/** « Autre chose » : deux flèches qui tournent. */
export const IconeAutreChose = (p: Proprietes) => (
  <Icone epaisseur={2} {...p}>
    <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" /><path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" /><path d="M3 21v-5h5" />
  </Icone>
);

/** « Mangé » : une coche. */
export const IconeCoche = (p: Proprietes) => (
  <Icone epaisseur={2.2} {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Icone>
);

/** Retour : un chevron vers la gauche. */
export const IconeRetour = (p: Proprietes) => (
  <Icone epaisseur={2} {...p}><path d="M15 5l-7 7 7 7" /></Icone>
);

/** Hors ligne : un nuage barré. */
export const IconeHorsLigne = (p: Proprietes) => (
  <Icone {...p}>
    <path d="M7.5 18.5h9.8a3.7 3.7 0 0 0 1.2-7.2A6 6 0 0 0 9 8.6" /><path d="M6.2 10.4A4.1 4.1 0 0 0 7.5 18.5" />
    <path d="M3.5 3.5l17 17" />
  </Icone>
);
