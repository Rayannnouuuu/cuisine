import type { ReactNode } from 'react';
import { IconeAujourdhui, IconeCourses, IconeProgres, IconeRecettes, IconeReglages } from './Icones.tsx';

export type Onglet = 'progres' | 'aujourdhui' | 'recettes' | 'courses' | 'reglages';

const ONGLETS: readonly { id: Onglet; libelle: string; icone: ReactNode }[] = [
  { id: 'progres', libelle: 'Progrès', icone: <IconeProgres /> },
  { id: 'aujourdhui', libelle: "Aujourd'hui", icone: <IconeAujourdhui /> },
  { id: 'recettes', libelle: 'Recettes', icone: <IconeRecettes /> },
  { id: 'courses', libelle: 'Courses', icone: <IconeCourses /> },
  { id: 'reglages', libelle: 'Réglages', icone: <IconeReglages /> },
];

/** Barre de navigation flottante et arrondie, en bas de l'écran (au-dessus de l'indicateur d'accueil). */
export function Navigation({ actif, surChoix }: { actif: Onglet; surChoix: (o: Onglet) => void }) {
  return (
    <nav className="barre" aria-label="Navigation principale">
      {ONGLETS.map((o) => (
        <button
          key={o.id} type="button" className="barre__onglet" aria-current={o.id === actif ? 'page' : undefined}
          onClick={() => surChoix(o.id)}
        >
          {o.icone}
          <span className="barre__libelle">{o.libelle}</span>
        </button>
      ))}
    </nav>
  );
}
