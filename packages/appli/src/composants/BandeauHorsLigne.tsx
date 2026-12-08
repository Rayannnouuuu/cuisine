import { useEffect, useState } from 'react';
import { IconeHorsLigne } from './Icones.tsx';

/** Vrai tant que le navigateur se dit en ligne (`navigator.onLine`), mis à jour aux événements online / offline. */
export function useEnLigne(): boolean {
  const [enLigne, setEnLigne] = useState(() => navigator.onLine);
  useEffect(() => {
    const maj = () => setEnLigne(navigator.onLine);
    window.addEventListener('online', maj);
    window.addEventListener('offline', maj);
    maj();
    return () => {
      window.removeEventListener('online', maj);
      window.removeEventListener('offline', maj);
    };
  }, []);
  return enLigne;
}

/** Bannière discrète en haut de l'écran, visible seulement hors ligne. */
export function BandeauHorsLigne() {
  const enLigne = useEnLigne();
  if (enLigne) return null;
  return (
    <div className="bandeau" role="status">
      <span className="bandeau__pilule"><IconeHorsLigne taille={16} />Hors ligne</span>
    </div>
  );
}
