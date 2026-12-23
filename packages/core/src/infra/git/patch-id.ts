import { spawn } from 'node:child_process';
import { BacklogError } from '../../domain/index.ts';
import { resolveBaseAndMergeBase } from './code-git.ts';

const FALLBACK_HISTORY_LIMIT = 500;

/**
 * Streams `git <logArgs>` into `git patch-id --stable` and returns the (small) patch-id output.
 * The diff never sits in memory: the two processes are piped, so no `maxBuffer` applies.
 */
function streamPatchIds(cwd: string, logArgs: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const log = spawn('git', ['log', '-p', '--no-ext-diff', ...logArgs], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const patchId = spawn('git', ['patch-id', '--stable'], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    let logStderr = '';
    let patchStderr = '';
    let logCode: number | null | undefined;
    let patchCode: number | null | undefined;
    let failed = false;

    const fail = (message: string): void => {
      if (failed) return;
      failed = true;
      log.kill();
      patchId.kill();
      reject(new BacklogError('GIT_ERROR', message));
    };
    const finish = (): void => {
      if (failed || logCode === undefined || patchCode === undefined) return;
      if (logCode !== 0) {
        fail(`git log failed: ${logStderr.trim() || `exit ${logCode}`}`);
      } else if (patchCode !== 0) {
        fail(`git patch-id failed: ${patchStderr.trim() || `exit ${patchCode}`}`);
      } else {
        resolve(output);
      }
    };

    log.stderr.setEncoding('utf8');
    patchId.stdout.setEncoding('utf8');
    patchId.stderr.setEncoding('utf8');
    log.stderr.on('data', (chunk: string) => {
      logStderr += chunk;
    });
    patchId.stdout.on('data', (chunk: string) => {
      output += chunk;
    });
    patchId.stderr.on('data', (chunk: string) => {
      patchStderr += chunk;
    });
    // patch-id may exit early on bad input; an EPIPE on the pipe is reported through its exit code.
    patchId.stdin.on('error', () => undefined);
    log.on('error', (err) => fail(`git log failed: ${err.message}`));
    patchId.on('error', (err) => fail(`git patch-id failed: ${err.message}`));
    log.on('close', (code) => {
      logCode = code;
      finish();
    });
    patchId.on('close', (code) => {
      patchCode = code;
      finish();
    });
    log.stdout.pipe(patchId.stdin);
  });
}

async function resolveSearchRange(
  repoDir: string,
  baseBranch: string | undefined,
): Promise<string[]> {
  try {
    const { mergeBaseSha } = await resolveBaseAndMergeBase(repoDir, baseBranch);
    return [`${mergeBaseSha}..HEAD`];
  } catch {
    return ['-n', String(FALLBACK_HISTORY_LIMIT), 'HEAD'];
  }
}

/**
 * Searches the commits a rebase can have rewritten (`<base>..HEAD`, or the last 500 commits when
 * no base resolves) for one whose `git patch-id --stable` matches `origSha`.
 */
export async function findRebasedCommitByPatchId(
  repoDir: string,
  origSha: string,
  baseBranch?: string,
): Promise<string | null> {
  let origOut: string;
  try {
    origOut = await streamPatchIds(repoDir, ['-n', '1', origSha]);
  } catch {
    return null;
  }
  const targetPatchId = origOut.trim().split(/\s+/)[0];
  if (!targetPatchId) {
    return null;
  }

  const range = await resolveSearchRange(repoDir, baseBranch);
  const headOut = await streamPatchIds(repoDir, range);
  for (const line of headOut.split(/\r?\n/)) {
    const [patchId, commitSha] = line.trim().split(/\s+/);
    if (patchId === targetPatchId && commitSha) {
      return commitSha;
    }
  }
  return null;
}
