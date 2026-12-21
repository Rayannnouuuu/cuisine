import type { Fringale, MomentFringale } from '@cuisine/core';
import { useState } from 'react';
import '../styles/suivi-jour.css';

const MOMENTS: readonly { id: MomentFringale; libelle: string }[] = [
  { id: 'matin', libelle: 'Matin' }, { id: 'apres_midi', libelle: 'Après-midi' }, { id: 'soir', libelle: 'Soir' },
];

interface Proprietes {
  /** « aujourd'hui » ou « hier » : le jour sur lequel porte la question. */
  quand: "aujourd'hui" | 'hier';
  /** La réponse déjà donnée pour ce jour, s'il y en a une. */
  reponse: Fringale | undefined;
  inactif: boolean;
  surReponse: (moments: MomentFringale[]) => void;
}

/**
 * « Fringale aujourd'hui ? » : Matin, Après-midi et Soir se cochent à plusieurs, « Non » répond sans fringale.
 * Une fois répondue, la question devient une ligne avec « Modifier ».
 */
export function QuestionFringale({ quand, reponse, inactif, surReponse }: Proprietes) {
  const [edition, setEdition] = useState(false);
  const [choix, setChoix] = useState<MomentFringale[]>([]);

  if (reponse && !edition) {
    const noms = MOMENTS.filter((m) => reponse.moments.includes(m.id)).map((m) => m.libelle.toLocaleLowerCase('fr-FR'));
    return (
      <section className="module suivi__fringale" aria-label="Fringale">
        <p>{noms.length === 0 ? `Pas de fringale ${quand}.` : `Fringale ${quand} : ${noms.join(', ')}.`}</p>
        <button type="button" className="pilule pilule--fond" disabled={inactif}
          onClick={() => { setChoix([...reponse.moments]); setEdition(true); }}>Modifier</button>
      </section>
    );
  }

  const envoyer = (moments: MomentFringale[]) => { surReponse(moments); setEdition(false); };
  return (
    <section className="module suivi__fringale" aria-labelledby="suivi-fringale">
      <h2 className="suivi__titre" id="suivi-fringale">{`Fringale ${quand} ?`}</h2>
      <div className="suivi__moments" role="group" aria-label="Moments de la fringale">
        {MOMENTS.map((m) => (
          <button key={m.id} type="button" className="pilule pilule--fond" aria-pressed={choix.includes(m.id)} disabled={inactif}
            onClick={() => setChoix((c) => (c.includes(m.id) ? c.filter((x) => x !== m.id) : [...c, m.id]))}>
            {m.libelle}
          </button>
        ))}
      </div>
      <div className="actions actions--cote-a-cote">
        <button type="button" className="pilule pilule--action" disabled={inactif || choix.length === 0}
          onClick={() => envoyer(MOMENTS.filter((m) => choix.includes(m.id)).map((m) => m.id))}>Enregistrer</button>
        <button type="button" className="pilule pilule--fond" disabled={inactif} onClick={() => envoyer([])}>Non</button>
      </div>
    </section>
  );
}
