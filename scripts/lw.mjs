#!/usr/bin/env node
// Lanza la CLI del núcleo conservando el directorio desde el que se invoca `pnpm lw`.
// `pnpm --filter … exec` cambia el cwd a packages/core y pnpm vuelve a fijar INIT_CWD en cada
// invocación anidada, así que la CLI nunca vería el repositorio del llamante. Aquí se ejecuta
// tsx directamente: INIT_CWD (el cwd original que fijó pnpm) o, si no existe, process.cwd().
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corePkg = path.join(root, 'packages/core');
const tsxCli = createRequire(path.join(corePkg, 'package.json')).resolve('tsx/cli');
const callerCwd = process.env.INIT_CWD ?? process.cwd();

const result = spawnSync(
  process.execPath,
  [
    tsxCli,
    '--tsconfig',
    path.join(corePkg, 'tsconfig.json'),
    path.join(corePkg, 'src/cli/main.ts'),
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit', cwd: callerCwd, env: { ...process.env, INIT_CWD: callerCwd } },
);
process.exit(result.status ?? 1);
