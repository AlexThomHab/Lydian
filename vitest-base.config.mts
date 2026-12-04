import { defineConfig } from 'vitest/config';

// Loaded by `ng test` (angular.json: "runnerConfig": true). The music generators are heavy, and
// under the full suite's parallel load a few of their tests can run past Vitest's 5 s default.
export default defineConfig({
  test: {
    testTimeout: 20_000,
  },
});
