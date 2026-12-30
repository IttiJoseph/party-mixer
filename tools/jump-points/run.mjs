// Bundles one of the scripts here with the app's own code and runs it: node tools/jump-points/run.mjs train <data folder>
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const [script, ...args] = process.argv.slice(2);
const here = fileURLToPath(new URL('.', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'jump-points-'));
await build({
  configFile: false,
  root: here,
  logLevel: 'error',
  build: { ssr: join(here, `${script}.ts`), outDir: out, rolldownOptions: { output: { entryFileNames: 'script.mjs' } } },
});
const { status } = spawnSync(process.execPath, [join(out, 'script.mjs'), ...args], { stdio: 'inherit' });
rmSync(out, { recursive: true });
process.exit(status ?? 1);
