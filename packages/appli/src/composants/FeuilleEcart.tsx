import { KCAL_ECART } from '@cuisine/core';
import type { TailleEcart } from '@cuisine/core';
import { kcal } from '../affichage.ts';
import { Feuille } from './FeuilleActions.tsx';
import '../styles/suivi-jour.css';

const TAILLES: readonly { id: TailleEcart; libelle: string; exemple: string }[] = [
  { id: 'petit', libelle: 'Petit', exemple: 'une viennoiserie' },
  { id: 'moyen', libelle: 'Moyen', exemple: 'un burger' },
  { id: 'gros', libelle: 'Gros', exemple: 'une pizza entière, apéritif compris' },
];

/** « J'ai craqué » : trois tailles, chacune avec un exemple ; un tapotement envoie l'écart. Rien à compenser ensuite. */
export function FeuilleEcart({ inactif, enLigne, surChoix, surFermer }: {
  inactif: boolean; enLigne: boolean; surChoix: (t: TailleEcart) => void; surFermer: () => void;
}) {
  return (
    <Feuille titre="J'ai craqué" surFermer={surFermer}>
      <p className="secondaire">Ça arrive : choisis la taille, on reprend au prochain repas.</p>
      {!enLigne && <p className="message message--info" role="status">Il faut du réseau pour ça</p>}
      <div className="suivi__tailles">
        {TAILLES.map((t) => (
          <button key={t.id} type="button" className="pilule pilule--fond pilule--large suivi__taille" disabled={inactif || !enLigne}
            onClick={() => surChoix(t.id)}>
            <span>{t.libelle} · {kcal(KCAL_ECART[t.id])}</span>
            <span className="secondaire">{t.exemple}</span>
          </button>
        ))}
      </div>
      <div className="actions">
        <button type="button" className="pilule pilule--large" onClick={surFermer}>Fermer</button>
      </div>
    </Feuille>
  );
}
