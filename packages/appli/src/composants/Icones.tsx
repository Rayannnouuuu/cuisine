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

/** Onglet « Aujourd'hui » : deux cercles concentriques. */
export const IconeAujourdhui = (p: Proprietes) => (
  <Icone {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /></Icone>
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
