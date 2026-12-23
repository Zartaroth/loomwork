import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: 'agents',
          root: './packages/agents',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          testTimeout: 120_000,
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'config',
          root: './packages/config',
          environment: 'node',
          include: ['eslint/**/*.test.ts'],
          testTimeout: 30_000,
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'board-ui',
          root: './packages/board-ui',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'orca-plugin:unit',
          root: './packages/orca-plugin',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.integration.test.ts'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'orca-plugin:integration',
          root: './packages/orca-plugin',
          environment: 'node',
          include: ['src/**/*.integration.test.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'cli:unit',
          root: './packages/cli',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.integration.test.ts'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'github:unit',
          root: './packages/github',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.integration.test.ts'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'github:integration',
          root: './packages/github',
          environment: 'node',
          include: ['src/**/*.integration.test.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'templates',
          root: './packages/templates',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'core:unit',
          root: './packages/core',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.integration.test.ts'],
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'core:integration',
          root: './packages/core',
          environment: 'node',
          include: ['src/**/*.integration.test.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
          restoreMocks: true,
        },
      },
      {
        test: {
          name: 'cli:integration',
          root: './packages/cli',
          environment: 'node',
          include: ['src/**/*.integration.test.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
          restoreMocks: true,
        },
      },
    ],
  },
});
