/**
 * Notifications push : abonnement du navigateur, enregistré dans `abonnement_push` (sécurité par ligne : l'utilisateur
 * ne voit que les siens). Sur iPhone, seules l'appli installée sur l'écran d'accueil et l'origine de production
 * peuvent s'abonner ; une adresse d'aperçu ne doit jamais créer d'abonnement.
 */
import { ORIGINE_PRODUCTION } from './config.ts';
import { supabase } from './supabase.ts';

export type ResultatNotifications = 'active' | 'ignore' | 'refuse' | 'non_installee' | 'non_production' | 'non_supporte';

/** Appli lancée depuis l'écran d'accueil : `display-mode: standalone`, ou `navigator.standalone` sur iOS. */
export function estInstallee(): boolean {
  if (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) return true;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Clé publique VAPID (base64url) en octets, comme l'exige `pushManager.subscribe`. */
function cleEnOctets(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const binaire = atob(base64);
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  return octets;
}

const prise = (): boolean => 'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis;

/**
 * Demande l'autorisation, abonne l'appareil et enregistre l'abonnement. Les refus attendus sont des résultats, pas
 * des exceptions ; une panne réseau ou serveur lève une exception (l'écran la dit en français).
 */
export async function activerNotifications(): Promise<ResultatNotifications> {
  if (location.origin !== ORIGINE_PRODUCTION) return 'non_production';
  if (!estInstallee()) return 'non_installee';
  if (!prise()) return 'non_supporte';

  const permission = await Notification.requestPermission();
  if (permission === 'default') return 'ignore'; // demande fermée sans réponse : rien n'est refusé
  if (permission !== 'granted') return 'refuse';

  const { data: cle, error: erreurCle } = await supabase.rpc('cle_publique_vapid');
  if (erreurCle || typeof cle !== 'string' || cle === '') throw new Error('cle_publique_vapid');

  const enregistrement = await navigator.serviceWorker.ready;
  const abonnement = await enregistrement.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: cleEnOctets(cle),
  });
  const { endpoint, keys } = abonnement.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('abonnement_incomplet');

  const { error } = await supabase
    .from('abonnement_push')
    .upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'utilisateur_id,endpoint' });
  if (error) throw new Error(error.message);
  return 'active';
}
