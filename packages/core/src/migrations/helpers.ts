import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { BacklogError } from '../domain/errors.ts';
import { REQUIRED_GITIGNORE_ENTRIES } from '../infra/storage.ts';
import type { MigrationContext, MigrationResult } from './types.ts';

const execFileAsync = promisify(execFile);

export async function runMigrationGit(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      encoding: 'utf8',
    });
    return stdout;
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
    const detail = err.stderr?.trim() || err.message || String(error);
    throw new BacklogError('GIT_ERROR', `Error ejecutando git ${args.join(' ')}: ${detail}`);
  }
}

export async function migrationRefExists(cwd: string, ref: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['show-ref', '--verify', '--quiet', ref], { cwd });
    return true;
  } catch {
    return false;
  }
}

export async function migrationHasOriginRemote(cwd: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['remote', 'get-url', 'origin'], { cwd });
    return true;
  } catch {
    return false;
  }
}

export async function migrationRemoteBranchExists(
  cwd: string,
  branchName: string,
): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['ls-remote', '--heads', 'origin', `refs/heads/${branchName}`],
      { cwd, encoding: 'utf8' },
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

export async function isTrackedInGit(cwd: string, relativePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('git', ['ls-files', '--', relativePath], {
      cwd,
      encoding: 'utf8',
    });
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * Construye un diff legible entre dos ficheros YAML de configuración.
 */
export function buildConfigDiff(
  beforeLabel: string,
  beforeText: string,
  afterLabel: string,
  afterText: string,
): string {
  const beforeLines = beforeText.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const afterLines = afterText.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const afterSet = new Set(afterLines);
  const beforeSet = new Set(beforeLines);

  const lines = [`--- ${beforeLabel}`, `+++ ${afterLabel}`];
  for (const line of beforeLines) {
    lines.push(afterSet.has(line) ? `  ${line}` : `- ${line}`);
  }
  for (const line of afterLines) {
    if (!beforeSet.has(line)) {
      lines.push(`+ ${line}`);
    }
  }
  return lines.join('\n');
}

export async function ensureRequiredGitignore(targetDir: string): Promise<boolean> {
  const gitignorePath = path.join(targetDir, '.gitignore');
  if (!existsSync(gitignorePath)) {
    await fs.writeFile(gitignorePath, `${REQUIRED_GITIGNORE_ENTRIES.join('\n')}\n`, 'utf8');
    return true;
  }
  const existingRaw = await fs.readFile(gitignorePath, 'utf8');
  const existingLines = new Set(
    existingRaw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  );
  const missing = REQUIRED_GITIGNORE_ENTRIES.filter((entry) => !existingLines.has(entry));
  if (missing.length === 0) {
    return false;
  }
  const normalized = existingRaw.replace(/\r\n/g, '\n');
  const prefix =
    normalized.length === 0 || normalized.endsWith('\n') ? normalized : `${normalized}\n`;
  await fs.writeFile(gitignorePath, `${prefix}${missing.join('\n')}\n`, 'utf8');
  return true;
}

export function resolvePushSkipReason(ctx: MigrationContext, hasOrigin: boolean): string | null {
  const envDisabled =
    ctx.env.BACKLOG_DISABLE_PUSH === '1' || ctx.env.BACKLOG_DISABLE_PUSH?.toLowerCase() === 'true';
  if (ctx.disablePush || envDisabled) {
    return 'push desactivado';
  }
  if (!hasOrigin) {
    return 'sin remoto origin';
  }
  return null;
}

export function emptyMigrationResult(id: string, description: string): MigrationResult {
  return {
    id,
    description,
    applied: false,
    plan: [],
    diff: null,
    commitSha: null,
    pushSkippedReason: null,
    pushedRemote: false,
    deletedLegacyRemote: false,
  };
}
