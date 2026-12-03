import { buildPushPayload } from '@block65/webcrypto-web-push';

export interface ClesVapid {
  publique: string;
  privee: string;
}
export interface AbonnementPush {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface MessagePush {
  titre: string;
  corps: string;
  url: string;
}
export type IssuePush = 'envoyee' | 'expiree' | 'echec';
/** Issue d'un envoi et statut HTTP du service push ; sans statut, l'envoi a levé (réseau, chiffrement, clés). */
export interface EnvoiPush {
  issue: IssuePush;
  statut?: number;
}

function base64urlVersOctets(texte: string): Uint8Array {
  const b64 = texte.replace(/-/g, '+').replace(/_/g, '/');
  const brut = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

function octetsVersBase64url(octets: Uint8Array): string {
  let s = '';
  for (const o of octets) s += String.fromCharCode(o);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function genererClesVapid(): Promise<ClesVapid> {
  const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', paire.privateKey);
  if (!jwk.x || !jwk.y || !jwk.d) throw new Error('export JWK incomplet');
  const point = new Uint8Array(65);
  point[0] = 0x04;
  point.set(base64urlVersOctets(jwk.x), 1);
  point.set(base64urlVersOctets(jwk.y), 33);
  return { publique: octetsVersBase64url(point), privee: jwk.d };
}

export async function envoyerPush(
  a: AbonnementPush,
  m: MessagePush,
  cles: ClesVapid,
  sujet: string,
  fetchImpl: typeof fetch = fetch,
): Promise<EnvoiPush> {
  try {
    const payload = await buildPushPayload(
      { data: JSON.stringify(m), options: { ttl: 3600, urgency: 'normal' } },
      { endpoint: a.endpoint, expirationTime: null, keys: { p256dh: a.p256dh, auth: a.auth } },
      { subject: sujet, publicKey: cles.publique, privateKey: cles.privee },
    );
    const { status: statut } = await fetchImpl(a.endpoint, payload);
    if (statut >= 200 && statut < 300) return { issue: 'envoyee', statut };
    if (statut === 404 || statut === 410) return { issue: 'expiree', statut };
    return { issue: 'echec', statut };
  } catch {
    // Aucun détail relayé : l'erreur pourrait citer la clé privée ou l'abonnement.
    return { issue: 'echec' };
  }
}

/** Issue seule de envoyerPush. */
export async function envoyerNotification(
  a: AbonnementPush,
  m: MessagePush,
  cles: ClesVapid,
  sujet: string,
  fetchImpl: typeof fetch = fetch,
): Promise<IssuePush> {
  return (await envoyerPush(a, m, cles, sujet, fetchImpl)).issue;
}
