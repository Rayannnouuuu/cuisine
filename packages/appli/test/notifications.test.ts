import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGINE_PRODUCTION } from '../src/config.ts';
import { activerNotifications, estInstallee } from '../src/notifications.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

const base = vi.mocked(supabase);
const upsert = vi.fn();
const subscribe = vi.fn();
const requestPermission = vi.fn();

/** API du navigateur simulées : origine, mode d'affichage, service worker, notifications. */
function navigateur(o: { origine?: string; installee?: boolean; permission?: string; sw?: boolean } = {}) {
  const { origine = ORIGINE_PRODUCTION, installee = true, permission = 'granted', sw = true } = o;
  vi.stubGlobal('location', { origin: origine });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: installee && q.includes('standalone') }));
  vi.stubGlobal('navigator', sw ? { serviceWorker: { ready: Promise.resolve({ pushManager: { subscribe } }) } } : {});
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { requestPermission });
  requestPermission.mockResolvedValue(permission);
}

beforeEach(() => {
  base.rpc.mockResolvedValue({ data: 'BB0e', error: null } as never); // « BB0e » : 0x04 0x1d 0x1e en base64url
  base.from.mockReturnValue({ upsert } as never);
  upsert.mockResolvedValue({ error: null });
  subscribe.mockResolvedValue({
    toJSON: () => ({ endpoint: 'https://push.exemple/abc', keys: { p256dh: 'P256', auth: 'AUTH' } }),
  });
});

describe('estInstallee', () => {
  it('vrai en mode standalone', () => {
    navigateur({ installee: true });
    expect(estInstallee()).toBe(true);
  });
  it('vrai avec navigator.standalone (iOS)', () => {
    navigateur({ installee: false });
    vi.stubGlobal('navigator', { standalone: true });
    expect(estInstallee()).toBe(true);
  });
  it('faux dans Safari', () => {
    navigateur({ installee: false });
    expect(estInstallee()).toBe(false);
  });
});

describe('activerNotifications', () => {
  it("hors de l'origine de production : non_production, aucun abonnement créé", async () => {
    navigateur({ origine: 'https://cuisine-git-test.vercel.app' });
    expect(await activerNotifications()).toBe('non_production');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("appli non installée : non_installee, sans demander l'autorisation", async () => {
    navigateur({ installee: false });
    expect(await activerNotifications()).toBe('non_installee');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('navigateur sans service worker : non_supporte', async () => {
    navigateur({ sw: false });
    expect(await activerNotifications()).toBe('non_supporte');
    expect(upsert).not.toHaveBeenCalled();
  });

  it('autorisation refusée : refuse, aucun abonnement', async () => {
    navigateur({ permission: 'denied' });
    expect(await activerNotifications()).toBe('refuse');
    expect(subscribe).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('demande fermée sans réponse (default) : ignore, distinct du refus', async () => {
    navigateur({ permission: 'default' });
    expect(await activerNotifications()).toBe('ignore');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('installée, bonne origine, autorisation : abonne avec la clé publique et enregistre endpoint et clés', async () => {
    navigateur();
    expect(await activerNotifications()).toBe('active');
    expect(base.rpc).toHaveBeenCalledWith('cle_publique_vapid');
    const options = subscribe.mock.calls[0]?.[0] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array };
    expect(options.userVisibleOnly).toBe(true);
    expect(Array.from(options.applicationServerKey)).toEqual([0x04, 0x1d, 0x1e]);
    expect(base.from).toHaveBeenCalledWith('abonnement_push');
    expect(upsert).toHaveBeenCalledWith(
      { endpoint: 'https://push.exemple/abc', p256dh: 'P256', auth: 'AUTH' },
      { onConflict: 'utilisateur_id,endpoint' },
    );
  });

  it("échec de l'enregistrement : l'erreur remonte, rien n'est annoncé comme actif", async () => {
    navigateur();
    upsert.mockResolvedValue({ error: { message: 'boom' } });
    await expect(activerNotifications()).rejects.toThrow();
  });
});
