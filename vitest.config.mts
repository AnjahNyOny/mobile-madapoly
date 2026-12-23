import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Le moteur (store + utils) est du TypeScript pur : on le teste sous Node en
// remplaçant uniquement les modules natifs qu'il importe indirectement.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'] },
  resolve: {
    alias: {
      'react-native': path.resolve(__dirname, 'tests/stubs/react-native.ts'),
      'expo-network': path.resolve(__dirname, 'tests/stubs/empty.ts'),
    },
  },
});
