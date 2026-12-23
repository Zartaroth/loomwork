import type { DetectEnv } from './env.ts';
import type { GithubDetection } from './types.ts';

/** `project` as its own quoted scope; `read:project` does not allow writing. */
const PROJECT_SCOPE = /(^|[\s,'"])project(?=[\s,'"]|$)/m;

export async function detectGithub(env: DetectEnv): Promise<GithubDetection> {
  if (env.which('gh') === null) {
    return { installed: false, authenticated: false, hasProjectScope: false };
  }
  const status = await env.run('gh', ['auth', 'status']);
  if (status.code !== 0) {
    return { installed: true, authenticated: false, hasProjectScope: false };
  }
  const scopes = `${status.stdout}\n${status.stderr}`
    .split('\n')
    .filter((line) => /token scopes/i.test(line))
    .join('\n');
  return { installed: true, authenticated: true, hasProjectScope: PROJECT_SCOPE.test(scopes) };
}
