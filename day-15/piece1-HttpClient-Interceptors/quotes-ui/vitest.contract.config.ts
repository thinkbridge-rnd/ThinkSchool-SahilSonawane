import { defineConfig } from 'vitest/config';

// Characterization (contract) tests against the REAL running Week-1 API.
// Separate from `ng test`: Node environment, only the contract/ folder.
// Run: npm run test:contract   (API must be running on http://localhost:5115)
export default defineConfig({
  test: {
    environment: 'node',
    include: ['contract/**/*.spec.ts'],
    testTimeout: 10_000,
  },
});
