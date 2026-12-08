/**
 * Session gardée sur le téléphone. supabase-js la garde dans le stockage local de l'appli, sous `CLE_SESSION`.
 *
 * Sa présence suffit pour ouvrir l'espace connecté sans attendre `supabase.auth.getSession()`. Celui-ci attend la fin
 * des réessais de rafraîchissement d'un jeton expiré : ~25 s sans réseau, le matin, après la nuit. Une session refusée
 * ensuite par le serveur émet `SIGNED_OUT`, qui ramène à la connexion.
 */
export const CLE_SESSION = 'cuisine-session';

/** Vrai si le stockage local porte une session complète (jetons et expiration). Lecture synchrone, sans réseau. */
export function sessionGardee(): boolean {
  try {
    const lu: unknown = JSON.parse(localStorage.getItem(CLE_SESSION) ?? 'null');
    const s = typeof lu === 'object' && lu !== null ? (lu as Record<string, unknown>) : undefined;
    return s !== undefined && typeof s.access_token === 'string' && s.access_token !== ''
      && typeof s.refresh_token === 'string' && s.refresh_token !== '' && typeof s.expires_at === 'number';
  } catch {
    return false; // stockage indisponible ou illisible : on attend getSession
  }
}
