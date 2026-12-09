/**
 * Version de l'appli (`version` de packages/appli/package.json) et date de sa construction (AAAA-MM-JJ, UTC),
 * injectées par Vite à la construction (`define` dans vite.config.ts) : la page « À propos » les affiche.
 */
declare const __VERSION_APPLI__: string;
declare const __CONSTRUCTION_APPLI__: string;

export const VERSION_APPLI: string = __VERSION_APPLI__;
export const CONSTRUCTION_APPLI: string = __CONSTRUCTION_APPLI__;
