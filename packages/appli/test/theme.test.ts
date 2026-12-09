import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');

describe('thème clair imposé', () => {
  const css = lire('../src/styles.css');
  const html = lire('../index.html');

  it('le mode sombre de l\'iPhone ne change pas les couleurs de l\'appli', () => {
    expect(css).not.toMatch(/prefers-color-scheme/);
    expect(css).toMatch(/:root\s*\{\s*color-scheme:\s*light;/);
  });

  it('la page déclare un seul schéma (clair) et une seule couleur de barre', () => {
    expect(html).toContain('<meta name="color-scheme" content="light only" />');
    const couleurs = [...html.matchAll(/<meta name="theme-color" content="([^"]+)"/g)].map((m) => m[1]);
    expect(couleurs).toEqual(['#FAF7F2']);
    expect(html).not.toMatch(/prefers-color-scheme/);
  });

  it('les jetons sombres restent inactifs tant que rien ne pose data-theme="sombre"', () => {
    expect(css).toMatch(/:root\[data-theme='sombre'\]\s*\{/);
  });
});
