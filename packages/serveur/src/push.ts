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

export async function envoyerNotification(
  a: AbonnementPush,
  m: MessagePush,
  cles: ClesVapid,
  sujet: string,
  fetchImpl: typeof fetch = fetch,
): Promise<IssuePush> {
  try {
    const payload = await buildPushPayload(
      { data: JSON.stringify(m), options: { ttl: 3600, urgency: 'normal' } },
      { endpoint: a.endpoint, expirationTime: null, keys: { p256dh: a.p256dh, auth: a.auth } },
      { subject: sujet, publicKey: cles.publique, privateKey: cles.privee },
    );
    const reponse = await fetchImpl(a.endpoint, payload);
    if (reponse.status >= 200 && reponse.status < 300) return 'envoyee';
    if (reponse.status === 404 || reponse.status === 410) return 'expiree';
    return 'echec';
  } catch {
    // Aucun détail relayé : l'erreur pourrait citer la clé privée ou l'abonnement.
    return 'echec';
  }
}
