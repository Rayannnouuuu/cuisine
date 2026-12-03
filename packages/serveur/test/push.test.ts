import { describe, expect, it } from 'vitest';
import { envoyerNotification, envoyerPush, genererClesVapid } from '../src/push.ts';
import type { AbonnementPush, ClesVapid, MessagePush } from '../src/push.ts';

function base64url(octets: Uint8Array): string {
  let s = '';
  for (const o of octets) s += String.fromCharCode(o);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decoder(texte: string): Uint8Array {
  const b64 = texte.replace(/-/g, '+').replace(/_/g, '/');
  const brut = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

async function abonnementDeTest(): Promise<AbonnementPush> {
  const paire = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const brute = new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey));
  return {
    endpoint: 'https://push.example.test/abonnement/abc',
    p256dh: base64url(brute),
    auth: base64url(crypto.getRandomValues(new Uint8Array(16))),
  };
}

const message: MessagePush = { titre: 'Ce matin', corps: 'Pâtes au pesto', url: '/aujourdhui' };

interface Appel {
  url: string;
  init: RequestInit;
}

function faussFetch(statut: number, appels: Appel[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    return new Response(null, { status: statut });
  }) as typeof fetch;
}

function entete(init: RequestInit, nom: string): string | null {
  return new Headers(init.headers).get(nom);
}

describe('clés VAPID', () => {
  it('produit un point non compressé de 65 octets et un scalaire de 32 octets', async () => {
    const cles = await genererClesVapid();
    const pub = decoder(cles.publique);
    expect(pub.length).toBe(65);
    expect(pub[0]).toBe(0x04);
    expect(decoder(cles.privee).length).toBe(32);
  });
});

describe('envoi', () => {
  it('appelle le point de terminaison avec les en-têtes VAPID et un corps chiffré', async () => {
    const cles = await genererClesVapid();
    const abo = await abonnementDeTest();
    const appels: Appel[] = [];
    await envoyerNotification(abo, message, cles, 'mailto:moi@example.test', faussFetch(201, appels));
    expect(appels).toHaveLength(1);
    const { url, init } = appels[0]!;
    expect(url).toBe(abo.endpoint);
    expect(init.method?.toUpperCase()).toBe('POST');
    const autorisation = entete(init, 'Authorization')!;
    expect(autorisation.startsWith('vapid t=')).toBe(true);
    expect(autorisation).toContain(`k=${cles.publique}`);
    expect(entete(init, 'Content-Encoding')).toBe('aes128gcm');
    expect(entete(init, 'TTL')).toBe('3600');
    expect((init.body as Uint8Array).byteLength).toBeGreaterThan(0);
  });
});

describe('statuts', () => {
  const cas: Array<[number, string]> = [
    [201, 'envoyee'],
    [410, 'expiree'],
    [404, 'expiree'],
    [500, 'echec'],
  ];
  for (const [statut, attendu] of cas) {
    it(`${statut} -> ${attendu}`, async () => {
      const cles: ClesVapid = await genererClesVapid();
      const abo = await abonnementDeTest();
      expect(await envoyerNotification(abo, message, cles, 'mailto:moi@example.test', faussFetch(statut))).toBe(attendu);
    });
  }

  it('une exception de fetch donne echec', async () => {
    const cles = await genererClesVapid();
    const abo = await abonnementDeTest();
    const casse = (async () => {
      throw new Error('réseau coupé');
    }) as unknown as typeof fetch;
    expect(await envoyerNotification(abo, message, cles, 'mailto:moi@example.test', casse)).toBe('echec');
  });
});

describe('envoyerPush : issue et statut du service push (M-2)', () => {
  const cas: Array<[number, string]> = [
    [201, 'envoyee'],
    [410, 'expiree'],
    [403, 'echec'],
    [503, 'echec'],
  ];
  for (const [statut, issue] of cas) {
    it(`${statut} -> ${issue}, statut ${statut}`, async () => {
      const cles = await genererClesVapid();
      const abo = await abonnementDeTest();
      expect(await envoyerPush(abo, message, cles, 'mailto:moi@example.test', faussFetch(statut))).toEqual({ issue, statut });
    });
  }

  it('une exception de fetch donne echec, sans statut', async () => {
    const cles = await genererClesVapid();
    const abo = await abonnementDeTest();
    const casse = (async () => {
      throw new Error('réseau coupé');
    }) as unknown as typeof fetch;
    expect(await envoyerPush(abo, message, cles, 'mailto:moi@example.test', casse)).toEqual({ issue: 'echec' });
  });
});
