import { satiete } from '../affichage.ts';

/** Satiété : trois pastilles et leur libellé (« Cale bien »). Le groupe porte le libellé, le texte visible est masqué. */
export function Pastilles({ score }: { score: number }) {
  const { niveau, libelle } = satiete(score);
  return (
    <span className="satiete">
      <span className="pastilles" role="img" aria-label={libelle}>
        {[1, 2, 3].map((i) => <span key={i} className={i <= niveau ? 'pastille pastille--pleine' : 'pastille'} />)}
      </span>
      <span aria-hidden="true">{libelle}</span>
    </span>
  );
}
