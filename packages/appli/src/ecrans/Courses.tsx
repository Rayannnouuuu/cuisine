import { EnTete } from '../composants/EnTete.tsx';

/** Liste de courses — emplacement (Task 7 : rayons, coches hors connexion, « Courses faites »). */
export function Courses() {
  return (
    <main className="ecran">
      <EnTete titre="Courses" />
      <section className="module">
        <p className="secondaire">Ta liste de courses s'affichera ici.</p>
      </section>
    </main>
  );
}
