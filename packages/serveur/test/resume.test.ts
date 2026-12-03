import { describe, expect, it } from 'vitest';
import { resumeDuJour } from '../src/resume.ts';
import type { JourStocke } from '../src/etat.ts';
import { referenceReelle } from './donnees.ts';

const ref = referenceReelle();
const nutr = (kcal: number) => ({ kcal, proteines: 0, glucides: 0, lipides: 0, sucres: 0, fibres: 0 });

describe('resumeDuJour', () => {
  it('titre et corps', () => {
    const [r1, r2, r3] = ref.recettes;
    const acc = ref.accompagnements[0]!;
    const base = { facteur: 1, poidsG: 0, legumesG: 0, satiete: 0, origine: 'cuisine' as const, date: '2026-12-07' };
    const jour: JourStocke = {
      date: '2026-12-07', approvisionne: false, ajustements: { desactives: [], mangeAilleurs: {}, passes: {} },
      plan: {
        date: '2026-12-07', relachements: [], avertissements: [],
        cibles: { cibleJourKcal: 2760, cibles: {}, ecartKcal: 0, modifie: false },
        repas: [
          { ...base, creneau: 'petit_dejeuner', recetteId: r1!.id, nutriments: nutr(600), coutEur: 1.5, statut: 'mange' },
          { ...base, creneau: 'dejeuner', recetteId: r2!.id, nutriments: nutr(1000.4), coutEur: 3.255, statut: 'prevu',
            accompagnement: { id: acc.id, ingredientId: acc.ingredientId, quantite: 100, unite: acc.unite, nutriments: nutr(100), coutEur: 0.2, poidsG: 100 } },
          { ...base, creneau: 'collation', recetteId: r3!.id, nutriments: nutr(300), coutEur: 0.5, statut: 'desactive' },
          { ...base, creneau: 'diner', recetteId: r3!.id, nutriments: nutr(800), coutEur: 2, statut: 'prevu' },
        ],
      },
    };
    const kcal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(2400.4);
    const eur = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(6.755);
    expect(resumeDuJour(jour, ref)).toEqual({
      titre: `Aujourd'hui : ≈ ${kcal} kcal · ≈ ${eur} €`,
      corps: `Déjeuner · ${r2!.nom} + ${acc.nom}\nDîner · ${r3!.nom}`,
    });
  });

  it('jour absent', () => {
    expect(resumeDuJour(undefined, ref)).toEqual({ titre: 'Plan du jour indisponible', corps: 'Ouvre l\'appli pour le calculer.' });
  });
});
