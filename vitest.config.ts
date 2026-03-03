import path from 'node:path';
import { defineConfig } from 'vitest/config';

const rootResolve = (...segments: string[]): string => path.resolve(__dirname, ...segments);

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: [
        'src/core/**/*.ts',
        'src/main/settings.ts',
        'src/main/preload.ts',
        'src/renderer/state/**/*.ts',
        'src/types/ipc.channels.ts',
      ],
      exclude: ['src/renderer/state/types.ts'],
      thresholds: {
        statements: 85,
        lines: 85,
        functions: 85,
        branches: 70,
      },
    },
    clearMocks: true,
    mockReset: true,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
  resolve: {
    alias: {
      '@main': rootResolve('src/main'),
      '@core': rootResolve('src/core'),
      '@app-types': rootResolve('src/types'),
      '@renderer': rootResolve('src/renderer'),
    },
  },
});
