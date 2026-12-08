/**
 * Parcours de bout en bout (e2e/), hors de `npm test` : `npm run e2e -w @cuisine/appli` construit l'appli puis le lance.
 * Les cas s'enchaînent sur un même téléphone simulé : un seul fichier, dans l'ordre.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
