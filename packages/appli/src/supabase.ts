import { createClient } from '@supabase/supabase-js';
import { CLE_PUBLIABLE, URL_SUPABASE } from './config.ts';
import { CLE_SESSION } from './session.ts';

/**
 * Client unique de l'appli. La session est gardée dans le stockage local de l'appli installée (sur iOS, distinct de
 * celui de Safari) et rafraîchie automatiquement. Le lien de confirmation d'inscription ouvre Safari : la session
 * qu'il porte y est lue, puis on se connecte dans l'appli installée.
 */
export const supabase = createClient(URL_SUPABASE, CLE_PUBLIABLE, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: CLE_SESSION },
});
