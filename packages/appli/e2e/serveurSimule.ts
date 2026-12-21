/**
 * Serveur Supabase simulé pour le parcours de bout en bout : aucune requête ne sort du poste.
 *
 * La fonction `cuisine` rejoue les vrais cas d'usage du serveur (`@cuisine/serveur` : assurer, autre chose, réglages,
 * courses…) sur un état gardé en mémoire et sur les vraies données de `data/`. Les plans, les recettes et la liste sont
 * donc réels, et la saisie envoyée par le premier lancement passe la vraie validation du serveur. Le reste (Auth,
 * PostgREST, RPC) répond comme Supabase sur les seules routes dont l'appli se sert ; toute autre requête est notée.
 */
import { creerRng } from '@cuisine/core';
import type { Creneau, Retour } from '@cuisine/core';
import {
  appliquerReglages, assurerHorizon, autreChose, changerStatut, dateLocale, enregistrerRetour, ErreurMetier,
  completerEtat, figerRepasPasses, listeDeCourses, marquerCoursesFaites, regenerer, vueSuivi,
} from '@cuisine/serveur';
import type { EtatUtilisateur, Reference, Resultat, Saisie } from '@cuisine/serveur';
import type { Route } from './playwright.ts';

export const URL_SUPABASE = 'https://zqkiwacqihwqjsobofij.supabase.co';
export const CLE_PUBLIABLE = 'sb_publishable_N_KBArrAWnJ4A5HuUZYhkw_AEWmCvZJ';
const UTILISATEUR = '00000000-0000-4000-8000-000000000e2e';
const CODES_409 = ['profil_absent', 'jour_passe', 'jour_hors_horizon', 'repas_absent', 'liste_absente'];

interface Reponse { statut: number; corps?: unknown }

const b64url = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');

export class ServeurSimule {
  etat: EtatUtilisateur | null = null;
  /** Coches enregistrées dans `article_coche`, par liste. */
  readonly coches = new Map<string, Set<string>>();
  /** Actions de la fonction `cuisine`, dans l'ordre, avec leur statut HTTP. */
  readonly actions: string[] = [];
  /** Requêtes qui ne correspondent à aucune route connue, ou mal formées (en-têtes manquants…). */
  readonly anomalies: string[] = [];
  /** Vrai pendant que le téléphone est « hors ligne » : toute requête échoue. */
  horsLigne = false;
  private graine = 1;
  private listes = 0;

  constructor(readonly ref: Reference, readonly maintenant: () => Date, readonly email: string) {}

  aujourdhui(): string {
    return dateLocale(this.maintenant(), this.etat?.reglages.fuseau ?? 'Europe/Paris');
  }

  /** La session renvoyée par Auth : un jeton de forme JWT (non signé : rien ne le vérifie), valable une heure. */
  private session(): Record<string, unknown> {
    const maintenant = this.maintenant();
    const exp = Math.floor(maintenant.getTime() / 1000) + 3600;
    const le = maintenant.toISOString();
    const user = {
      id: UTILISATEUR, aud: 'authenticated', role: 'authenticated', email: this.email, email_confirmed_at: le,
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], created_at: le, updated_at: le,
    };
    const jeton = [b64url({ alg: 'HS256', typ: 'JWT' }), b64url({ sub: UTILISATEUR, exp, role: 'authenticated', aud: 'authenticated', email: this.email }), 'e2e'].join('.');
    return { access_token: jeton, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'rafraichissement-e2e', user };
  }

  /** Action de la fonction `cuisine`, comme `creerGestionnaire` (packages/serveur/src/http.ts), sans base. */
  cuisine(c: Record<string, unknown>): Reponse {
    const maintenant = this.maintenant();
    const graine = this.graine++;
    const rng = creerRng(graine);
    const fabriqueRng = () => creerRng(graine);
    const etat = this.etat && figerRepasPasses(this.etat, maintenant);
    const aujourdhui = this.aujourdhui();
    const plan = (r: Resultat): Reponse => {
      const { listeFaite: _faite, ...suite } = r.etat;
      this.etat = suite;
      const jours = suite.jours.filter((j) => j.date >= aujourdhui).sort((x, y) => x.date.localeCompare(y.date));
      // Contrat du serveur (plan 5) : chaque réponse de plan porte aussi le suivi du jour et la vue de Progrès.
      return { statut: 200, corps: { jours, avertissements: r.avertissements, achatsEnPlus: r.achatsEnPlus, ...vueSuivi(completerEtat(suite)!, aujourdhui) } };
    };
    try {
      if (c.action === 'reglages') {
        const saisie = { profil: c.profil, preferences: c.preferences, reglages: c.reglages } as Saisie;
        return plan(appliquerReglages(etat, this.ref, aujourdhui, saisie, rng, fabriqueRng));
      }
      if (!etat) throw new ErreurMetier('profil_absent');
      const date = c.date as string;
      const creneau = c.creneau as Creneau;
      switch (c.action) {
        case 'assurer': return plan(assurerHorizon(etat, this.ref, aujourdhui, rng, fabriqueRng));
        case 'autre_chose': return plan(autreChose(etat, this.ref, aujourdhui, date, creneau, rng));
        case 'regenerer': return plan(regenerer(etat, this.ref, aujourdhui, date, rng));
        case 'statut': {
          const statut = c.statut as 'mange' | 'mange_ailleurs' | 'desactive' | 'prevu';
          return plan(changerStatut(etat, this.ref, aujourdhui, date, creneau, statut, c.kcal as number | null | undefined, rng, maintenant));
        }
        case 'retour':
          return plan(enregistrerRetour(etat, this.ref, aujourdhui, { recetteId: c.recetteId as string, type: c.type as Retour['type'] }, rng));
        case 'courses_faites': return plan(marquerCoursesFaites(etat, this.ref, aujourdhui));
        case 'courses': {
          const r = listeDeCourses(etat, this.ref, aujourdhui, c.du as string | undefined, c.au as string | undefined);
          const ouverte = r.etat.listeOuverte;
          // La base donne un identifiant à une liste neuve.
          this.etat = ouverte && ouverte.id === null ? { ...r.etat, listeOuverte: { ...ouverte, id: `liste-e2e-${++this.listes}` } } : r.etat;
          // Contrat du serveur (plan 4, Task 3) : la réponse porte le budget courses de la semaine, null s'il n'est pas réglé.
          return {
            statut: 200,
            corps: { listeId: this.etat.listeOuverte?.id ?? null, liste: r.liste, budgetSemaineEur: this.etat.profil.budgetSemaineEur ?? null },
          };
        }
        default:
          return { statut: 400, corps: { erreur: 'requete_invalide', details: ['action inconnue'] } };
      }
    } catch (e) {
      if (!(e instanceof ErreurMetier)) throw e;
      return { statut: CODES_409.includes(e.code) ? 409 : 400, corps: { erreur: e.code, details: e.details } };
    }
  }

  /** Répond à une requête vers l'adresse Supabase (à brancher sur `context.route`). */
  async repondre(route: Route): Promise<void> {
    const requete = route.request();
    if (this.horsLigne) return route.abort('internetdisconnected');
    const url = new URL(requete.url());
    const methode = requete.method();
    const entetes = requete.headers();
    const cors: Record<string, string> = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': entetes['access-control-request-headers'] ?? 'authorization, apikey, content-type, x-client-info',
    };
    if (methode === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const envoyer = ({ statut, corps }: Reponse) => route.fulfill({
      status: statut, headers: { ...cors, 'content-type': 'application/json; charset=utf-8' },
      body: corps === undefined ? '' : JSON.stringify(corps),
    });
    const cle = `${methode} ${url.pathname}`;
    if (entetes.apikey !== CLE_PUBLIABLE) this.anomalies.push(`${cle} : clé publiable absente`);
    const corps = (): Record<string, unknown> => JSON.parse(requete.postData() ?? '{}') as Record<string, unknown>;
    const connecte = (): boolean => (entetes.authorization ?? '').startsWith('Bearer ey');

    switch (cle) {
      case 'POST /auth/v1/token': return envoyer({ statut: 200, corps: this.session() });
      case 'GET /auth/v1/user': return envoyer({ statut: 200, corps: this.session().user });
      case 'POST /auth/v1/logout': return envoyer({ statut: 204 });
      case 'POST /functions/v1/cuisine': {
        if (!connecte()) {
          this.anomalies.push(`${cle} : jeton absent`);
          return envoyer({ statut: 401, corps: { erreur: 'non_authentifie', details: [] } });
        }
        const action = corps();
        const r = this.cuisine(action);
        this.actions.push(`${String(action.action)}:${r.statut}`);
        return envoyer(r);
      }
      case 'GET /rest/v1/profil': {
        const e = this.etat;
        return envoyer({ statut: 200, corps: e ? [{ profil: e.profil, preferences: e.preferences, reglages: e.reglages }] : [] });
      }
      case 'POST /rest/v1/rpc/charger_reference': return envoyer({ statut: 200, corps: this.ref });
      case 'POST /rest/v1/rpc/cle_publique_vapid': return envoyer({ statut: 200, corps: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM' });
      case 'GET /rest/v1/ingredient':
        return envoyer({ statut: 200, corps: this.ref.ingredients.map((i) => ({ id: i.id, nom: i.nom })) });
      case 'GET /rest/v1/retour': {
        // Favoris et exclusions de la bibliothèque : `type=in.(favori,…)`, dans l'ordre où ils ont été donnés.
        const types = /^in\.\((.*)\)$/.exec(url.searchParams.get('type') ?? '')?.[1]?.split(',') ?? [];
        const lignes = (this.etat?.retours ?? []).filter((r) => types.includes(r.type)).map((r) => ({ recette_id: r.recetteId, type: r.type }));
        return envoyer({ statut: 200, corps: lignes });
      }
      case 'GET /rest/v1/article_coche': {
        const liste = url.searchParams.get('liste_id')?.replace(/^eq\./, '') ?? '';
        return envoyer({ statut: 200, corps: [...(this.coches.get(liste) ?? [])].map((ingredient_id) => ({ ingredient_id })) });
      }
      case 'POST /rest/v1/article_coche': {
        const lignes = [corps()].flat() as { liste_id: string; ingredient_id: string }[];
        for (const l of lignes) {
          const s = this.coches.get(l.liste_id) ?? new Set<string>();
          s.add(l.ingredient_id);
          this.coches.set(l.liste_id, s);
        }
        return envoyer({ statut: 201 });
      }
      case 'GET /rest/v1/prix_utilisateur': {
        const prix = this.etat?.prixUtilisateur ?? {};
        return envoyer({ statut: 200, corps: Object.entries(prix).map(([ingredient_id, p]) => ({ ingredient_id, prix: p })) });
      }
      case 'POST /rest/v1/prix_utilisateur': {
        // Correction d'un prix : un upsert sur la clé primaire (utilisateur_id, ingredient_id), prix > 0 (contrainte check).
        if (url.searchParams.get('on_conflict') !== 'utilisateur_id,ingredient_id' || !/resolution=merge-duplicates/.test(entetes.prefer ?? '')) {
          this.anomalies.push(`${cle} : upsert sur (utilisateur_id, ingredient_id) attendu`);
        }
        const lignes = [corps()].flat() as { ingredient_id: string; prix: unknown }[];
        if (!this.etat || lignes.some((l) => typeof l.prix !== 'number' || l.prix <= 0)) {
          return envoyer({ statut: 400, corps: { code: '23514', message: 'prix refusé par la contrainte check' } });
        }
        const nouveaux = Object.fromEntries(lignes.map((l) => [l.ingredient_id, l.prix as number]));
        this.etat = { ...this.etat, prixUtilisateur: { ...this.etat.prixUtilisateur, ...nouveaux } };
        return envoyer({ statut: 201 });
      }
      case 'DELETE /rest/v1/prix_utilisateur': {
        const ingredient = url.searchParams.get('ingredient_id')?.replace(/^eq\./, '') ?? '';
        if (this.etat) {
          const { [ingredient]: _retire, ...reste } = this.etat.prixUtilisateur;
          this.etat = { ...this.etat, prixUtilisateur: reste };
        }
        return envoyer({ statut: 204 });
      }
      case 'DELETE /rest/v1/article_coche': {
        const liste = url.searchParams.get('liste_id')?.replace(/^eq\./, '') ?? '';
        const ingredient = url.searchParams.get('ingredient_id')?.replace(/^eq\./, '') ?? '';
        this.coches.get(liste)?.delete(ingredient);
        return envoyer({ statut: 204 });
      }
      default:
        this.anomalies.push(`${cle} : route inconnue`);
        return envoyer({ statut: 404, corps: { message: 'route inconnue du serveur simulé' } });
    }
  }
}
