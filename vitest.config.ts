import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const rootPkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')
) as { version?: string };

export default defineConfig({
  define: {
    __FINDECK_APP_VERSION__: JSON.stringify(String(rootPkg.version || '0.0.0').replace(/^v/i, '').trim()),
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts']
  }
});
