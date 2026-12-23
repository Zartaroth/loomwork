import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { BacklogConfig } from '@loomwork/core';
import { parseGitHubRemoteUrl } from '@loomwork/github';

const execFileAsync = promisify(execFile);

/**
 * Resolves the HTTPS GitHub repository URL from `loomwork.yaml` or `git remote get-url origin`.
 */
export async function resolveGithubRepoUrl(
  config: BacklogConfig | null,
  repoDir: string | null,
): Promise<string | null> {
  if (config?.github.owner && config.github.repo) {
    return `https://github.com/${config.github.owner}/${config.github.repo}`;
  }
  if (!repoDir) {
    return null;
  }
  try {
    const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin'], {
      cwd: repoDir,
      encoding: 'utf8',
      timeout: 3000,
    });
    const parsed = parseGitHubRemoteUrl(stdout);
    return parsed ? `https://github.com/${parsed.owner}/${parsed.repo}` : null;
  } catch {
    return null;
  }
}
