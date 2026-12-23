import { spawn } from 'node:child_process';
import type { BacklogService } from '@loomwork/core';
import { runGithubSyncInit, type GitHubPort } from '@loomwork/github';
import type { GithubPort } from './types.ts';

export interface RealGithubPortInput {
  readonly getService: () => BacklogService;
  readonly getGitHub: () => GitHubPort;
  readonly env: NodeJS.ProcessEnv;
  readonly root: string;
}

/** The refresh opens a browser, so it runs with the terminal attached. */
function refreshInTerminal(root: string, env: NodeJS.ProcessEnv): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('gh', ['auth', 'refresh', '-s', 'project'], {
      cwd: root,
      env,
      stdio: 'inherit',
    });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

export function createGithubPort(input: RealGithubPortInput): GithubPort {
  return {
    refreshScope: () => refreshInTerminal(input.root, input.env),
    syncInit: () => runGithubSyncInit(input.getService(), input.getGitHub(), {}),
  };
}
