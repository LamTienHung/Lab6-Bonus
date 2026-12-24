import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/unit/**/*.test.ts'], hookTimeout: 300_000 }, // first run downloads mongod
});
