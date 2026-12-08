/** En-tête d'écran : une petite ligne au-dessus (date, étape…) et le titre de l'écran (seul h1 de l'écran). */
export function EnTete({ titre, dessus }: { titre: string; dessus?: string }) {
  return (
    <header className="en-tete">
      {dessus && <p className="date-du-jour">{dessus}</p>}
      <h1 className="titre-ecran">{titre}</h1>
    </header>
  );
}
