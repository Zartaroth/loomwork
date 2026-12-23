// Builds the deployable board image and runs `loomwork board --serve --help` in it.
// Prints "skipped" when docker is not available. Not part of `pnpm test`.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const tag = 'loomwork-board:docker-check';

function run(args) {
  return spawnSync('docker', args, { cwd: repoRoot, stdio: 'inherit' });
}

const probe = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
  stdio: 'ignore',
});
if (probe.error || probe.status !== 0) {
  console.log('docker:check skipped: docker is not available.');
  process.exit(0);
}

console.log(`docker:check building ${tag} from ${repoRoot}`);
const build = run(['build', '-f', 'packages/web/Dockerfile', '-t', tag, '.']);
if (build.status !== 0) {
  console.error('docker:check failed: the image does not build.');
  process.exit(1);
}

console.log('docker:check running `loomwork board --serve --help` in the image');
const help = run(['run', '--rm', tag, '--help']);
if (help.status !== 0) {
  console.error('docker:check failed: the image does not run the board help.');
  process.exit(1);
}
console.log('docker:check ok');
