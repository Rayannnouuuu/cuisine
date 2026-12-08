import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { AuthError } from '@supabase/supabase-js';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { supabase } from '../supabase.ts';

const MESSAGES = {
  identifiants: 'E-mail ou mot de passe incorrect.',
  nonConfirme: "Confirme d'abord ton adresse avec le lien reçu par e-mail, puis connecte-toi.",
  dejaInscrit: 'Un compte existe déjà avec cette adresse : connecte-toi.',
  motDePasseFaible: 'Mot de passe trop faible : choisis-en un plus long.',
  emailInvalide: "Cette adresse e-mail n'est pas valide.",
  inscriptionsFermees: 'Les inscriptions sont fermées : connecte-toi avec ton compte.',
  compteUnique: "Ce compte ne peut pas être créé : l'appli n'accepte qu'un seul compte.",
  tropDeTentatives: 'Trop de tentatives : réessaie dans quelques minutes.',
  reseau: 'Pas de réseau : réessaie une fois connecté.',
  defaut: 'La connexion a échoué. Réessaie dans un instant.',
} as const;

/** Message français pour une erreur de Supabase Auth (code d'abord, message anglais en dernier recours). */
export function messageErreurAuth(e: AuthError): string {
  if (isAuthRetryableFetchError(e)) return MESSAGES.reseau;
  switch (e.code) {
    case 'invalid_credentials': return MESSAGES.identifiants;
    case 'email_not_confirmed': return MESSAGES.nonConfirme;
    case 'user_already_exists':
    case 'email_exists': return MESSAGES.dejaInscrit;
    case 'weak_password': return MESSAGES.motDePasseFaible;
    case 'email_address_invalid':
    case 'validation_failed': return MESSAGES.emailInvalide;
    case 'signup_disabled':
    case 'email_provider_disabled': return MESSAGES.inscriptionsFermees;
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit': return MESSAGES.tropDeTentatives;
    default: break;
  }
  if (e.status === 429) return MESSAGES.tropDeTentatives;
  // La base refuse un second compte (déclencheur compte_unique) : Auth répond par une erreur générique.
  if (/database error saving new user/i.test(e.message)) return MESSAGES.compteUnique;
  if (/invalid login credentials/i.test(e.message)) return MESSAGES.identifiants;
  if (/email not confirmed/i.test(e.message)) return MESSAGES.nonConfirme;
  return MESSAGES.defaut;
}

type Intention = 'connexion' | 'inscription';

/**
 * Connexion par e-mail et mot de passe (un lien magique s'ouvrirait dans Safari, pas dans l'appli installée).
 * « Créer mon compte » inscrit avec les mêmes champs. Une connexion réussie émet SIGNED_IN : App affiche la suite.
 */
export function Connexion() {
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const intention = useRef<Intention>('connexion');
  // Garde synchrone : le bouton désactivé n'est rendu qu'après ce tour, un second tapotement immédiat est ignoré ici.
  const occupe = useRef(false);

  async function soumettre(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (occupe.current) return;
    occupe.current = true;
    setEnCours(true);
    setErreur(null);
    setInfo(null);
    const identifiants = { email: email.trim(), password: motDePasse };
    try {
      if (intention.current === 'inscription') {
        const { data, error } = await supabase.auth.signUp({
          ...identifiants, options: { emailRedirectTo: window.location.origin },
        });
        if (error) setErreur(messageErreurAuth(error));
        // Adresse déjà inscrite : Supabase répond un succès sans identité (anti-énumération) et n'envoie pas d'e-mail.
        else if (data.user?.identities?.length === 0) setErreur(MESSAGES.dejaInscrit);
        else if (!data.session) setInfo("Compte créé : confirme ton adresse dans l'e-mail reçu, puis connecte-toi.");
      } else {
        const { error } = await supabase.auth.signInWithPassword(identifiants);
        if (error) setErreur(messageErreurAuth(error));
      }
    } catch {
      setErreur(MESSAGES.defaut);
    } finally {
      occupe.current = false;
      setEnCours(false);
    }
  }

  return (
    <main className="ecran connexion">
      <header className="en-tete">
        <p className="surtitre">Cuisine</p>
        <h1 className="titre-ecran">Connexion</h1>
        <p className="chapeau">Retrouve tes repas du jour, rassasiants, dans tes calories et ton budget.</p>
      </header>

      <form className="module module--grand formulaire" onSubmit={(ev) => void soumettre(ev)} aria-busy={enCours}>
        <div className="champ">
          <label className="champ__libelle" htmlFor="connexion-email">E-mail</label>
          <input
            id="connexion-email" className="champ__saisie" type="email" name="email" inputMode="email"
            autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required
            value={email} onChange={(ev) => setEmail(ev.target.value)}
          />
        </div>
        <div className="champ">
          <label className="champ__libelle" htmlFor="connexion-mot-de-passe">Mot de passe</label>
          <input
            id="connexion-mot-de-passe" className="champ__saisie" type="password" name="password"
            autoComplete="current-password" required
            value={motDePasse} onChange={(ev) => setMotDePasse(ev.target.value)}
          />
        </div>

        {erreur && <p className="message message--erreur" role="alert">{erreur}</p>}
        {info && <p className="message message--info" role="status">{info}</p>}

        <div className="actions">
          <button
            type="submit" className="pilule pilule--action pilule--large" disabled={enCours}
            onClick={() => { intention.current = 'connexion'; }}
          >
            Se connecter
          </button>
          <button
            type="submit" className="pilule pilule--fond pilule--large" disabled={enCours}
            onClick={() => { intention.current = 'inscription'; }}
          >
            Créer mon compte
          </button>
        </div>
      </form>

      <p className="note">
        Première fois ? Crée ton compte dans Safari, confirme ton adresse avec le lien reçu par e-mail, puis
        reviens ici pour te connecter.
      </p>
    </main>
  );
}
