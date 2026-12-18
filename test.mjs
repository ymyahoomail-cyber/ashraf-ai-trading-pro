import * as esbuild from 'esbuild';
import { spawnSync } from 'node:child_process';
await esbuild.build({ entryPoints: ['tests/core.test.ts'], bundle: true, platform: 'node', outfile: 'dist-test/core.test.cjs', logLevel: 'warning' });
process.exit(spawnSync(process.execPath, ['--test', 'dist-test/core.test.cjs', 'tests/server.test.mjs'], { stdio: 'inherit' }).status ?? 1);
