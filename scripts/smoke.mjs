#!/usr/bin/env node
// End-to-end smoke test: packs the CLI, installs it into an empty project and drives the
// main workflow, always inside a clean sandbox (temporary HOME, PATH with only node, npm,
// npx and git, a fake Orca and no GitHub variables). See examples/README.md.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkOrcaLog, checkTarball } from './smoke/checks.mjs';
import { readOrcaLog } from './smoke/fake-orca.mjs';
import { SmokeFailure, expect, output, run, runOk } from './smoke/run.mjs';
import { createSandbox } from './smoke/sandbox.mjs';
import { checkWebBoard } from './smoke/web-step.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI_DIR = path.join(REPO_ROOT, 'packages/cli');

function parseArgs(argv) {
  const keepAt = argv.indexOf('--keep');
  if (keepAt === -1) {
    return { keep: null };
  }
  const dir = argv[keepAt + 1];
  if (!dir || dir.startsWith('--')) {
    console.error('usage: pnpm smoke [--keep <dir>]');
    process.exit(2);
  }
  return { keep: path.resolve(process.cwd(), dir) };
}

let stepNumber = 0;
function pass(label) {
  stepNumber += 1;
  console.log(`ok ${stepNumber} - ${label}`);
}

function listTarball(tarball, ctx) {
  const listing = runOk('tarball contents', 'tar', ['-tzf', tarball], {
    env: { PATH: process.env.PATH ?? '' },
  });
  const files = listing.stdout
    .split('\n')
    .filter((line) => line && !line.endsWith('/'))
    .map((line) => line.replace(/^package\//, ''));
  const manifest = runOk('tarball contents', 'tar', ['-xzOf', tarball, 'package/package.json'], {
    env: { PATH: process.env.PATH ?? '' },
  });
  ctx.tarballFiles = files;
  return { files, packageJson: JSON.parse(manifest.stdout) };
}

function stepBuildAndPack(ctx) {
  const build = run('pnpm', ['exec', 'turbo', 'run', 'build', '--filter=loomwork'], {
    cwd: REPO_ROOT,
    env: process.env,
  });
  expect('build the CLI', build.command, build.code === 0, output(build));
  const packDir = path.join(ctx.tmp, 'pack');
  mkdirSync(packDir);
  const pack = runOk(
    'npm pack',
    'npm',
    ['pack', '--ignore-scripts', '--json', '--pack-destination', packDir],
    { cwd: CLI_DIR, env: ctx.sandbox.env },
  );
  const packed = JSON.parse(pack.stdout);
  // npm prints an array, or an object keyed by package name, depending on its version
  const entry = Array.isArray(packed) ? packed[0] : Object.values(packed)[0];
  ctx.tarball = path.join(packDir, entry.filename);
  pass(`built and packed ${path.basename(ctx.tarball)}`);
}

function stepCheckTarball(ctx) {
  const problems = checkTarball(listTarball(ctx.tarball, ctx));
  expect('tarball contents', `tar -tzf ${ctx.tarball}`, problems.length === 0, problems.join('\n'));
  pass(`tarball has ${ctx.tarballFiles.length} files, no dependencies`);
}

function stepInstall(ctx) {
  const { env } = ctx.sandbox;
  const opts = { cwd: ctx.project, env };
  mkdirSync(ctx.project, { recursive: true });
  runOk('create the project', 'git', ['init', '-b', 'develop'], opts);
  runOk('create the project', 'git', ['config', 'user.name', 'Smoke Test'], opts);
  runOk('create the project', 'git', ['config', 'user.email', 'smoke@example.invalid'], opts);
  writeFileSync(
    path.join(ctx.project, 'package.json'),
    '{\n  "name": "smoke-demo",\n  "private": true\n}\n',
  );
  runOk('create the project', 'git', ['add', '.'], opts);
  runOk('create the project', 'git', ['commit', '-m', 'chore: init'], opts);
  runOk(
    'npm install',
    'npm',
    ['install', ctx.tarball, '--offline', '--no-audit', '--no-fund'],
    opts,
  );
  const bin = path.join(ctx.project, 'node_modules/.bin/loomwork');
  expect(
    'npm install',
    'npm install <tarball>',
    existsSync(bin),
    'node_modules/.bin/loomwork is missing',
  );
  pass('installed the tarball into an empty project (offline)');
}

function lw(step, ctx, args, extra = {}) {
  return runOk(step, 'npx', ['--no-install', 'loomwork', ...args], {
    cwd: ctx.project,
    env: ctx.sandbox.env,
    ...extra,
  });
}

function stepInit(ctx) {
  const init = lw('loomwork init', ctx, [
    'init',
    '--yes',
    '--mode',
    'new',
    '--name',
    'smoke-demo',
    '--goal',
    'Prove the packed CLI works end to end',
    '--tools',
    'claude,cursor',
    '--no-github',
    '--no-automation',
  ]);
  const has = (file) => existsSync(path.join(ctx.project, file));
  for (const file of [
    '.loomwork/loomwork.yaml',
    'docs/constitution.md',
    'AGENTS.md',
    'CLAUDE.md',
    '.cursor',
    'orca.yaml',
  ]) {
    expect('loomwork init', init.command, has(file), `${file} was not written\n${output(init)}`);
  }
  const constitution = readFileSync(path.join(ctx.project, 'docs/constitution.md'), 'utf8');
  expect(
    'loomwork init',
    init.command,
    /draft/i.test(constitution),
    'docs/constitution.md is not marked as a draft',
  );
  const orcaCalls = readOrcaLog(ctx.sandbox.orcaLog);
  const problems = checkOrcaLog(orcaCalls);
  const detail = `${problems.join('\n')}\nfake Orca calls:\n${orcaCalls.join('\n') || '(none)'}\n${output(init)}`;
  expect('fake Orca log', ctx.sandbox.orcaLog, problems.length === 0, detail);
  pass('init wrote the backlog, draft docs, agent files and orca.yaml; Orca saw no --approve');
}

const TICKET_SPEC = `### Objective

Check that a ticket created by the Owner can reach ready.

### Context

Created by the smoke test (\`pnpm smoke\`).

### Scope

Nothing is built; the ticket only exists to move through the board.

### Done when

- [ ] AC1 - The ticket is ready.
`;

function stepWorkflow(ctx) {
  const specFile = path.join(ctx.tmp, 'ticket-spec.md');
  writeFileSync(specFile, TICKET_SPEC);
  const create = lw('create a ticket', ctx, [
    'create',
    '--spec-file',
    specFile,
    '--title',
    'Second ticket',
    '--type',
    'feature',
    '--role',
    'builder',
  ]);
  const id = /\b([A-Z]{2,}-\d{4})\b/.exec(create.stdout)?.[1];
  expect(
    'create a ticket',
    create.command,
    id !== undefined,
    `no ticket id in:\n${output(create)}`,
  );
  lw('move to ready', ctx, ['move', id, 'ready']);
  // `init --tools` does not persist `agents.tools` yet (proposed as a bug), so the Owner sets
  // it; otherwise `agents check` and `upgrade` treat the Cursor files as stale.
  lw('set agents.tools', ctx, ['config', 'set', 'agents.tools', '["claude","cursor"]']);
  const checks = [['check'], ['board'], ['agents', 'check']];
  for (const args of checks) {
    lw(`loomwork ${args.join(' ')}`, ctx, args);
  }
  pass(`created ${id}, moved it to ready; check, board and agents check exit 0`);
}

function stepUpgrade(ctx) {
  const upgrade = lw('loomwork upgrade --dry-run', ctx, ['upgrade', '--dry-run']);
  expect(
    'loomwork upgrade --dry-run',
    upgrade.command,
    /nothing to do/i.test(upgrade.stdout),
    output(upgrade),
  );
  pass('upgrade --dry-run: nothing to do');
}

async function main() {
  const { keep } = parseArgs(process.argv.slice(2));
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'loomwork-smoke-'));
  const ctx = {
    tmp,
    project: keep ?? path.join(tmp, 'project'),
    sandbox: createSandbox({ tmp, repoRoot: REPO_ROOT, callerEnv: process.env }),
  };
  if (keep !== null && existsSync(keep) && run('ls', ['-A', keep]).stdout.trim() !== '') {
    console.error(`--keep ${keep} exists and is not empty; remove it first`);
    process.exit(2);
  }
  try {
    stepBuildAndPack(ctx);
    stepCheckTarball(ctx);
    stepInstall(ctx);
    stepInit(ctx);
    stepWorkflow(ctx);
    pass(await checkWebBoard(ctx, lw));
    stepUpgrade(ctx);
    console.log(`smoke passed (${stepNumber} steps)${keep ? `; project kept in ${keep}` : ''}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  if (error instanceof SmokeFailure) {
    console.error(`not ok ${stepNumber + 1} - ${error.step}\n$ ${error.command}\n${error.output}`);
  } else {
    console.error(error);
  }
  process.exit(1);
});
