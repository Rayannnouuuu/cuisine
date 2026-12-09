/**
 * Le téléphone annonce qu'il n'a pas de réseau (`navigator.onLine` faux) : inutile d'attendre une requête. Un réseau
 * annoncé mais injoignable n'est pas détecté ici : la requête échoue alors d'elle-même.
 */
export const sansReseau = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;
