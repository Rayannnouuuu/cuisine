import { useId } from 'react';
import type { ReactNode } from 'react';
import { NB } from '../affichage.ts';
import { EnTete } from '../composants/EnTete.tsx';
import { IconeRetour } from '../composants/Icones.tsx';
import { CONSTRUCTION_APPLI, VERSION_APPLI } from '../version.ts';
import '../styles/donnees.css';

/** « texte » avec les espaces insécables de la typographie française. */
const guillemets = (texte: string): string => `«${NB}${texte}${NB}»`;
/** « 25 % », sans coupure entre le nombre et son unité. */
const pc = (n: number | string): string => `${n}${NB}%`;

/** « 9 décembre 2026 » à partir de AAAA-MM-JJ. */
function dateDeConstruction(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

function Bloc({ titre, children }: { titre: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="module a-propos__bloc" aria-labelledby={id}>
      <h2 className="module__titre" id={id}>{titre}</h2>
      {children}
    </section>
  );
}

function Rubrique({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="a-propos__rubrique">
      <h3 className="a-propos__sous-titre">{titre}</h3>
      {children}
    </div>
  );
}

/**
 * Page « À propos », ouverte depuis Réglages : sources des données (citation Ciqual obligatoire, voir data/README.md),
 * « Comment sont calculés les chiffres ? » (cahier §4.2, §5.1, §5.2, §5.4 ; budget de la semaine, conception du
 * plan 4 §7), avertissement médical (§10) et version de l'appli.
 */
export function APropos({ surRetour }: { surRetour: () => void }) {
  return (
    <main className="ecran a-propos">
      <button type="button" className="pilule pilule--icone a-propos__retour" aria-label="Retour" onClick={surRetour}>
        <IconeRetour />
      </button>
      <EnTete titre="À propos" />
      <p className="chapeau">
        Cuisine te propose chaque jour des repas qui calent, dans tes calories et ton budget. Voici d'où viennent ses
        chiffres et comment ils sont calculés.
      </p>

      <Bloc titre="D'où viennent les données">
        <p>Valeurs nutritionnelles : <cite>Anses. Table de composition nutritionnelle des aliments Ciqual 2025</cite>.</p>
        <p className="secondaire">
          Données publiées par l'Anses sous Licence Ouverte / Open Licence (Etalab), version 2020, sur data.gouv.fr, et
          sous licence CC BY 4.0 sur Zenodo (DOI 10.5281/zenodo.17550133).
        </p>
        <p>
          Les valeurs de chaque recette sont calculées par l'appli à partir de Ciqual, pour les quantités à l'état cru,
          telles qu'on les achète.
        </p>
        <p>
          Prix : moyennes estimées pour un supermarché français, fin 2026. Ton magasin peut être plus ou moins cher ; un
          prix que tu corriges remplace le prix moyen.
        </p>
      </Bloc>

      <Bloc titre="Comment sont calculés les chiffres ?">
        <Rubrique titre="Ton besoin en calories">
          <p>
            On estime d'abord ton métabolisme de base avec la formule de Mifflin-St Jeor, à partir de ton poids, de ta
            taille, de ton âge et de ton sexe. On le multiplie ensuite par ton niveau d'activité, de 1,2 (sédentaire) à
            1,9 (très intense).
          </p>
          <p>
            {`Pour perdre du poids, on retire ${pc(15)} par défaut, ${pc(20)} au plus ; pour en prendre, on ajoute ${pc(10)}. `}
            Si tu fixes ta propre cible, elle remplace ce calcul. La cible est arrondie à 10{NB}kcal près et ne descend
            jamais sous ton métabolisme de base : un déficit trop fort entretient les fringales.
          </p>
        </Rubrique>

        <Rubrique titre="La répartition entre les repas">
          <p>
            {`Par défaut, la journée se partage ainsi : petit-déjeuner ${pc(25)}, déjeuner ${pc(35)}, collation ${pc(10)}, `}
            {`dîner ${pc(30)}. Aucun repas ne dépasse ${pc(45)} de la journée, et la collation fait au moins 120${NB}kcal.`}
          </p>
          <p>
            {`Quand tu sautes un repas, sa part va aux autres. Quand tu manges ailleurs, ceux qui restent gardent au moins `}
            {`${pc(70)} de leur part : ce sont toujours de vrais repas. Rien n'est jamais compensé les jours suivants.`}
          </p>
        </Rubrique>

        <Rubrique titre="Le coût des repas et des courses">
          <p>
            Le coût d'un repas compte ce que tu utilises vraiment, au prorata : 100{NB}g pris dans un sachet de 500{NB}g
            comptent pour un cinquième du prix du sachet.
          </p>
          <p>
            La liste de courses, elle, compte des paquets entiers, arrondis au paquet du dessus : son total est donc plus
            élevé que la somme des repas. Les produits du placard (épices, huile…) sont mis à part.
          </p>
        </Rubrique>

        <Rubrique titre="Le budget de la semaine">
          <p>
            Quand tu fixes un budget courses par semaine, l'appli en tire le budget de chaque repas : pour une journée,
            budget de la semaine ÷ 7 × 0,75, partagé entre les repas au prorata de leurs calories.
            {` Les ${pc(25)} mis de côté couvrent ce qui reste des paquets entiers.`}
          </p>
          <p>
            Ce budget se compare au total de la liste de courses de la semaine, sans les produits du placard. Pour limiter
            les restes, l'appli préfère les recettes qui reprennent des ingrédients déjà prévus dans la semaine.
          </p>
        </Rubrique>

        <Rubrique titre="La satiété">
          <p>
            Chaque repas reçoit une note de satiété de 0 à 100. Elle monte avec les protéines et les fibres pour
            100{NB}kcal, et quand le plat a du volume pour ses calories ; elle baisse quand l'énergie vient surtout des
            sucres. {`Elle s'affiche en trois niveaux : ${guillemets('Cale peu')}, ${guillemets('Cale bien')}, ${guillemets('Cale très bien')}.`}
          </p>
          <p>
            Repères visés : au déjeuner et au dîner, au moins 25{NB}g de protéines, 7{NB}g de fibres et 150{NB}g de
            légumes ; au petit-déjeuner, 15{NB}g de protéines et 5{NB}g de fibres ; à la collation, 8{NB}g de protéines ou
            4{NB}g de fibres. Sur la journée : 1,2{NB}g de protéines par kilo de poids et 30{NB}g de fibres.
          </p>
        </Rubrique>

        <Rubrique titre={`Pourquoi ${guillemets('≈')} partout`}>
          <p>
            Les valeurs de Ciqual sont des moyennes, et les produits, les quantités servies et les prix varient. Toutes les
            calories et tous les coûts sont donc des estimations : {`d'où le ${guillemets('≈')} devant chaque chiffre.`}
          </p>
        </Rubrique>
      </Bloc>

      <Bloc titre="Avertissement">
        <p>
          Cuisine n'est pas un dispositif médical. Les repères nutritionnels proposés sont des valeurs courantes,
          réglables, et ne sont pas des prescriptions.
        </p>
        <p>
          En cas de pathologie, de grossesse ou de trouble du comportement alimentaire, consulte un professionnel de
          santé : son avis prime sur celui de l'appli.
        </p>
      </Bloc>

      <p className="note">{`Version ${VERSION_APPLI}, construite le ${dateDeConstruction(CONSTRUCTION_APPLI)}.`}</p>
    </main>
  );
}
