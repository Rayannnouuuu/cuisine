/**
 * Playwright préinstallé sur le poste (jamais `playwright install`, aucune dépendance ajoutée au dépôt) : chargé par
 * `require`, qui le trouve par NODE_PATH. Les types ci-dessous ne couvrent que ce dont le parcours se sert.
 */
import { createRequire } from 'node:module';

type Nom = string | RegExp;
type Etat = 'attached' | 'detached' | 'visible' | 'hidden';

export interface Requete {
  url(): string;
  method(): string;
  postData(): string | null;
  headers(): Record<string, string>;
}

export interface Route {
  request(): Requete;
  fulfill(o: { status?: number; headers?: Record<string, string>; body?: string }): Promise<void>;
  abort(code?: string): Promise<void>;
}

interface Cherchable {
  getByRole(role: string, o?: { name?: Nom; exact?: boolean; level?: number; checked?: boolean }): Localisateur;
  getByText(texte: Nom, o?: { exact?: boolean }): Localisateur;
  getByLabel(texte: Nom, o?: { exact?: boolean }): Localisateur;
  locator(selecteur: string): Localisateur;
}

export interface Localisateur extends Cherchable {
  click(o?: { timeout?: number }): Promise<void>;
  check(o?: { timeout?: number }): Promise<void>;
  fill(valeur: string): Promise<void>;
  waitFor(o?: { state?: Etat; timeout?: number }): Promise<void>;
  isVisible(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
  isChecked(): Promise<boolean>;
  count(): Promise<number>;
  first(): Localisateur;
  nth(i: number): Localisateur;
  textContent(): Promise<string | null>;
  allTextContents(): Promise<string[]>;
}

export interface MessageConsole { type(): string; text(): string }

export interface Page extends Cherchable {
  goto(url: string): Promise<unknown>;
  reload(): Promise<unknown>;
  evaluate<R>(f: () => R | Promise<R>): Promise<R>;
  evaluate<R, A>(f: (a: A) => R | Promise<R>, a: A): Promise<R>;
  waitForFunction(f: () => unknown, a?: undefined, o?: { timeout?: number }): Promise<unknown>;
  setViewportSize(t: { width: number; height: number }): Promise<void>;
  addStyleTag(o: { content: string }): Promise<unknown>;
  screenshot(o: { path: string; fullPage?: boolean }): Promise<unknown>;
  on(evenement: 'console', f: (m: MessageConsole) => void): void;
  on(evenement: 'pageerror', f: (e: Error) => void): void;
  on(evenement: 'request', f: (r: Requete) => void): void;
}

export interface SessionCdp {
  send(methode: string, parametres?: Record<string, unknown>): Promise<unknown>;
  on(evenement: string, f: (parametres: Record<string, unknown>) => void): void;
  detach(): Promise<void>;
}

/** Un service worker en cours d'exécution : `evaluate` s'exécute dans son contexte global. */
export interface Travailleur {
  url(): string;
  evaluate<R>(f: () => R | Promise<R>): Promise<R>;
}

export interface Contexte {
  newPage(): Promise<Page>;
  serviceWorkers(): Travailleur[];
  route(motif: string | RegExp, gestionnaire: (r: Route) => unknown): Promise<void>;
  setOffline(horsLigne: boolean): Promise<void>;
  grantPermissions(permissions: string[], o?: { origin?: string }): Promise<void>;
  newCDPSession(page: Page): Promise<SessionCdp>;
  /** `setFixedTime` installe l'horloge de Playwright : `Date` figée, minuteries au rythme réel, que `fastForward` avance. */
  clock: { setFixedTime(t: Date): Promise<void>; fastForward(ms: number): Promise<void> };
  close(): Promise<void>;
}

export interface OptionsContexte {
  viewport: { width: number; height: number };
  deviceScaleFactor?: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  locale?: string;
  timezoneId?: string;
  colorScheme?: 'light' | 'dark';
  serviceWorkers?: 'allow' | 'block';
}

export interface Navigateur {
  newContext(o: OptionsContexte): Promise<Contexte>;
  close(): Promise<void>;
}

interface Playwright { chromium: { launch(): Promise<Navigateur> } }

export const { chromium } = createRequire(import.meta.url)('playwright') as Playwright;
