import { describe, expect, it } from 'vitest';
import { besoinCalorique, metabolismeBase } from '../src/calories.ts';
import { ajouterJours, ecartJours, jourSemaine } from '../src/dates.ts';
import {
  arriveeEstimee, assezDePesees, cibleDepart, decisionCible, dernierChangement, KCAL_ECART,
  objectifProteines, optionsRythme, penteKgSemaine, plancherKcal, serieTendance, suiviActif,
} from '../src/suivi.ts';
import type { AjustementCible, ObjectifPoids, Pesee, Profil } from '../src/types.ts';
import { PROFIL_TEST } from './fixtures.ts';

const AUJOURDHUI = '2026-03-02';
const DEPART = ajouterJours(AUJOURDHUI, -28);
const OBJECTIF: ObjectifPoids = { poidsViseKg: 80, rythmeKgSemaine: 0.5, poidsDepartKg: 90, dateDepart: DEPART };
const PROFIL: Profil = {
  ...PROFIL_TEST, age: 35, poidsKg: 90, activite: 'sedentaire', objectif: 'perte',
  cibleManuelleKcal: 2200, objectifPoids: OBJECTIF,
};
const depense = besoinCalorique(PROFIL).depense;

/** Pesées tous les `pas` jours, de `depart` à `fin`, avec une variation de `kgSemaine` (négatif = perte). */
function pesees(depart: string, fin: string, kgSemaine: number, pas = 3, base = 90): Pesee[] {
  const r: Pesee[] = [];
  for (let j = 0; j <= ecartJours(depart, fin); j += pas) {
    r.push({ date: ajouterJours(depart, j), poidsKg: Math.round((base + (kgSemaine / 7) * j) * 10) / 10 });
  }
  return r;
}
const adj = (jours: number, p: Partial<AjustementCible> = {}): AjustementCible => ({
  date: ajouterJours(AUJOURDHUI, -jours), ancienneKcal: 2200, nouvelleKcal: 2100, raison: 'lente',
  penteKgSemaine: -0.1, rythmeKgSemaine: 0.5, ...p,
});

describe('suivi — constantes et profil', () => {
  it('écarts en kcal', () => {
    expect(KCAL_ECART).toEqual({ petit: 200, moyen: 500, gros: 1000 });
  });
  it('suiviActif', () => {
    expect(suiviActif(PROFIL)).toBe(true);
    expect(suiviActif({ ...PROFIL, objectif: 'maintien' })).toBe(false);
    expect(suiviActif({ ...PROFIL, objectifPoids: undefined })).toBe(false);
  });
  it('plancher = plus petit multiple de 10 ≥ MB', () => {
    expect(metabolismeBase(PROFIL)).toBe(1855);
    expect(plancherKcal(PROFIL)).toBe(1860);
  });
});

describe('cibleDepart', () => {
  it('0,25 : dépense − 275 arrondie à 10, non limitée', () => {
    const c = cibleDepart(PROFIL, 0.25);
    expect(c.kcal).toBe(Math.round((depense - 275) / 10) * 10);
    expect(c.limiteeParMb).toBe(false);
    expect(c.rythmeEffectifKgSemaine).toBe(0.25);
  });
  it('rythme sous le MB : plancher, limitée, rythme effectif recalculé', () => {
    const p = { ...PROFIL, poidsKg: 60 }; // dépense ≈ 1 600 : 0,75 passerait sous le MB
    const c = cibleDepart(p, 0.75);
    expect(c.kcal).toBe(plancherKcal(p));
    expect(c.limiteeParMb).toBe(true);
    expect(c.rythmeEffectifKgSemaine).toBeCloseTo(((besoinCalorique(p).depense - c.kcal) * 7) / 7700, 10);
    expect(c.rythmeEffectifKgSemaine).toBeLessThan(0.75);
  });
  it('kcal toujours multiple de 10', () => {
    for (const poidsKg of [55, 62, 71, 90, 117]) {
      for (const o of optionsRythme({ ...PROFIL, poidsKg })) expect(o.kcal % 10).toBe(0);
    }
  });
});

describe('optionsRythme', () => {
  it('à 60 kg, 0,75 est désactivé (> 0,6 kg)', () => {
    const o = optionsRythme({ ...PROFIL, poidsKg: 60 });
    expect(o.map((x) => x.rythme)).toEqual([0.25, 0.5, 0.75]);
    expect(o.map((x) => x.autorise)).toEqual([true, true, false]);
  });
  it('à 90 kg, les trois sont autorisés', () => {
    expect(optionsRythme(PROFIL).every((x) => x.autorise)).toBe(true);
  });
});

describe('serieTendance', () => {
  it('une pesée : la série vaut ce poids chaque jour', () => {
    const s = serieTendance([{ date: '2026-03-01', poidsKg: 90 }], '2026-03-05');
    expect(s).toHaveLength(5);
    expect(s.every((x) => x.poidsKg === 90)).toBe(true);
    expect(s[4]?.date).toBe('2026-03-05');
  });
  it('interpole entre deux pesées et lisse à 10 %', () => {
    const s = serieTendance([{ date: '2026-03-01', poidsKg: 90 }, { date: '2026-03-11', poidsKg: 88 }], '2026-03-11');
    expect(s).toHaveLength(11);
    let t = 90;
    for (let k = 1; k <= 10; k++) {
      t += 0.1 * (90 - 0.2 * k - t); // J5 sert 89 en entrée
      expect(s[k]?.poidsKg).toBeCloseTo(t, 2);
    }
  });
  it('deux pesées le même jour : la dernière du tableau compte', () => {
    const s = serieTendance(
      [{ date: '2026-03-01', poidsKg: 90 }, { date: '2026-03-02', poidsKg: 95 }, { date: '2026-03-02', poidsKg: 91 }],
      '2026-03-02',
    );
    expect(s[1]?.poidsKg).toBe(90.1);
  });
  it('trou de 30 jours sans erreur, valeurs arrondies à 0,01', () => {
    const s = serieTendance([{ date: '2026-01-01', poidsKg: 90 }, { date: '2026-01-31', poidsKg: 85 }], '2026-02-10');
    expect(s).toHaveLength(41);
    for (const x of s) expect(Math.round(x.poidsKg * 100) / 100).toBe(x.poidsKg);
  });
  it('aucune pesée avant la date : série vide', () => {
    expect(serieTendance([], '2026-03-01')).toEqual([]);
    expect(serieTendance([{ date: '2026-03-05', poidsKg: 90 }], '2026-03-01')).toEqual([]);
  });
});

describe('penteKgSemaine', () => {
  it('−0,1 kg par jour → −0,7', () => {
    const t: Pesee[] = Array.from({ length: 30 }, (_, k) => ({ date: ajouterJours('2026-01-01', k), poidsKg: 90 - 0.1 * k }));
    expect(penteKgSemaine(t, '2026-01-30')).toBeCloseTo(-0.7, 6);
  });
  it('moins de 2 points dans les 21 derniers jours → null', () => {
    expect(penteKgSemaine([{ date: '2026-01-01', poidsKg: 90 }], '2026-01-01')).toBeNull();
    const t: Pesee[] = [{ date: '2026-01-01', poidsKg: 90 }, { date: '2026-01-02', poidsKg: 89 }];
    expect(penteKgSemaine(t, '2026-02-15')).toBeNull();
  });
});

describe('assezDePesees', () => {
  const p = (jours: number[]): Pesee[] => jours.map((j) => ({ date: ajouterJours('2026-03-01', j), poidsKg: 90 }));
  it('3 pesées sur 14 jours → vrai', () => expect(assezDePesees(p([0, 7, 14]), '2026-03-01')).toBe(true));
  it('3 pesées sur 13 jours → faux', () => expect(assezDePesees(p([0, 7, 13]), '2026-03-01')).toBe(false));
  it('2 pesées sur 20 jours → faux', () => expect(assezDePesees(p([0, 20]), '2026-03-01')).toBe(false));
  it('pesées avant `depuis` ignorées', () => {
    expect(assezDePesees(p([-10, 0, 7, 13]), '2026-03-01')).toBe(false);
    expect(assezDePesees(p([-10, 0, 7, 14]), '2026-03-01')).toBe(true);
  });
});

describe('dernierChangement', () => {
  it('départ sans ajustement', () => expect(dernierChangement([], OBJECTIF)).toBe(DEPART));
  it('ignore les décisions sans changement, retient manuel et départ', () => {
    const a = [
      adj(20), adj(7, { ancienneKcal: 2100, nouvelleKcal: 2100, raison: 'dans_le_rythme' }),
    ];
    expect(dernierChangement(a, OBJECTIF)).toBe(ajouterJours(AUJOURDHUI, -20));
    expect(dernierChangement([...a, adj(3, { nouvelleKcal: 2200, ancienneKcal: 2200, raison: 'manuel' })], OBJECTIF))
      .toBe(ajouterJours(AUJOURDHUI, -3));
  });
});

describe('decisionCible', () => {
  const decider = (kgSemaine: number, extra: Partial<Parameters<typeof decisionCible>[0]> = {}, base = 90) =>
    decisionCible({
      aujourdhui: AUJOURDHUI, profil: PROFIL, ajustements: [],
      pesees: pesees(DEPART, AUJOURDHUI, kgSemaine, 3, base), ...extra,
    });

  it('perte 0,2 kg/sem → lente, −100', () => {
    const d = decider(-0.2);
    expect(d?.ajustement).toMatchObject({ raison: 'lente', ancienneKcal: 2200, nouvelleKcal: 2100, rythmeKgSemaine: 0.5 });
    expect(d?.poidsTendanceKg).toBeGreaterThan(89);
  });
  it('prise de poids → lente (−100)', () => {
    expect(decider(0.3)?.ajustement).toMatchObject({ raison: 'lente', nouvelleKcal: 2100 });
  });
  it('perte 0,5 → dans le rythme, inchangée', () => {
    expect(decider(-0.5)?.ajustement).toMatchObject({ raison: 'dans_le_rythme', nouvelleKcal: 2200 });
  });
  it('perte 0,9 → rapide, +100', () => {
    expect(decider(-0.9)?.ajustement).toMatchObject({ raison: 'rapide', nouvelleKcal: 2300 });
  });
  it('perte de 1,2 % par semaine avec rythme 0,75 → rapide', () => {
    const profil = { ...PROFIL, objectifPoids: { ...OBJECTIF, rythmeKgSemaine: 0.75 as const } };
    expect(decider(-1.08, { profil })?.ajustement.raison).toBe('rapide');
  });
  it('lente mais cible − 100 sous le plancher → inchangée, raison plancher', () => {
    const profil = { ...PROFIL, cibleManuelleKcal: 1900 };
    expect(decider(-0.1, { profil })?.ajustement).toMatchObject({ raison: 'plancher', nouvelleKcal: 1900 });
  });
  it('poids de tendance qui remonte le plancher → cible remontée au plancher', () => {
    const profil = { ...PROFIL, cibleManuelleKcal: 1860 };
    const d = decider(1, { profil });
    expect(d?.ajustement.nouvelleKcal).toBe(plancherKcal({ ...profil, poidsKg: d!.poidsTendanceKg }));
    expect(d?.ajustement.nouvelleKcal).toBeGreaterThan(1860);
  });
  it('dernier changement il y a 13 jours → null', () => {
    expect(decider(-0.2, { ajustements: [adj(13)] })).toBeNull();
  });
  it('changement manuel il y a 10 jours → null', () => {
    expect(decider(-0.2, { ajustements: [adj(10, { raison: 'manuel', nouvelleKcal: 2200 })] })).toBeNull();
  });
  it('décision dans_le_rythme il y a 7 jours (pas un changement) → décision rendue', () => {
    const a = adj(7, { ancienneKcal: 2200, nouvelleKcal: 2200, raison: 'dans_le_rythme' });
    expect(decider(-0.2, { ajustements: [a] })?.ajustement.raison).toBe('lente');
  });
  it('2 pesées seulement depuis le dernier changement → null', () => {
    const p = [...pesees(DEPART, ajouterJours(AUJOURDHUI, -15), -0.2), { date: ajouterJours(AUJOURDHUI, -14), poidsKg: 89.5 },
      { date: AUJOURDHUI, poidsKg: 89 }];
    expect(decider(0, { pesees: p, ajustements: [adj(14)] })).toBeNull();
  });
  it('objectif atteint → null', () => {
    expect(decider(0, { pesees: pesees(DEPART, AUJOURDHUI, 0, 3, 79) })).toBeNull();
  });
  it('profil en maintien (pause) → null', () => {
    expect(decider(-0.2, { profil: { ...PROFIL, objectif: 'maintien' } })).toBeNull();
  });
  it('aucune pesée → null', () => {
    expect(decider(0, { pesees: [] })).toBeNull();
  });

  it('simulation de 26 semaines : jamais deux changements à moins de 14 jours, jamais sous le plancher', () => {
    const depart = '2026-01-05'; // lundi
    const objectif: ObjectifPoids = { poidsViseKg: 60, rythmeKgSemaine: 0.5, poidsDepartKg: 90, dateDepart: depart };
    let profil: Profil = { ...PROFIL, cibleManuelleKcal: 2200, objectifPoids: objectif };
    const toutes: Pesee[] = [];
    const ajustements: AjustementCible[] = [];
    const changements: string[] = [];
    const phases = [-0.2, -1.2, 0.3];
    let poids = 90;
    for (let j = 0; j <= 182; j++) {
      const date = ajouterJours(depart, j);
      poids += phases[Math.floor(j / 28) % 3]! / 7;
      toutes.push({ date, poidsKg: Math.round(poids * 10) / 10 });
      if (jourSemaine(date) !== 1 || j === 0) continue;
      const d = decisionCible({ aujourdhui: date, profil, pesees: toutes, ajustements });
      if (d === null) continue;
      ajustements.push(d.ajustement);
      expect(d.ajustement.nouvelleKcal).toBeGreaterThanOrEqual(plancherKcal({ ...profil, poidsKg: d.poidsTendanceKg }));
      if (d.ajustement.nouvelleKcal !== d.ajustement.ancienneKcal) {
        changements.push(date);
        profil = { ...profil, cibleManuelleKcal: d.ajustement.nouvelleKcal };
      }
    }
    expect(changements.length).toBeGreaterThan(2);
    for (let i = 1; i < changements.length; i++) {
      expect(ecartJours(changements[i - 1]!, changements[i]!)).toBeGreaterThanOrEqual(14);
    }
  });
});

describe('objectifProteines', () => {
  const avec = (poidsViseKg?: number): Profil => ({
    ...PROFIL, objectifPoids: poidsViseKg === undefined ? undefined : { ...OBJECTIF, poidsViseKg },
  });
  it('1,6 g × poids visé, borné à 90–180 g', () => {
    expect(objectifProteines(avec(80))).toBe(128);
    expect(objectifProteines(avec(50))).toBe(90);
    expect(objectifProteines(avec(120))).toBe(180);
  });
  it('sans objectif : 1,2 g × poids', () => expect(objectifProteines(avec())).toBe(108));
});

describe('arriveeEstimee', () => {
  const base = {
    aujourdhui: DEPART, objectif: OBJECTIF, poidsTendanceKg: 90, penteKgSemaine: null as number | null,
    assez: false, rythmeEffectifKgSemaine: 0.5,
  };
  it('sans assez de pesées : rythme prévu (départ + 140 jours)', () => {
    expect(arriveeEstimee(base)).toBe(ajouterJours(DEPART, 140));
  });
  it('avec assez et une pente de −0,8 : rythme mesuré', () => {
    const r = arriveeEstimee({ ...base, assez: true, penteKgSemaine: -0.8, rythmeEffectifKgSemaine: 1 });
    expect(r).toBe(ajouterJours(DEPART, Math.round((10 / 0.8) * 7)));
  });
  it('pente nulle ou positive avec assez : rythme prévu', () => {
    expect(arriveeEstimee({ ...base, assez: true, penteKgSemaine: 0 })).toBe(ajouterJours(DEPART, 140));
    expect(arriveeEstimee({ ...base, assez: true, penteKgSemaine: 0.4 })).toBe(ajouterJours(DEPART, 140));
  });
  it('rythme effectif plus lent que le prévu : le plus lent des deux', () => {
    expect(arriveeEstimee({ ...base, rythmeEffectifKgSemaine: 0.4 })).toBe(ajouterJours(DEPART, 175));
  });
  it('objectif atteint → null', () => {
    expect(arriveeEstimee({ ...base, poidsTendanceKg: 80 })).toBeNull();
  });
});
