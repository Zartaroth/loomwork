import type { DetectEnv } from '../detect/index.ts';

/** The Project's web address; user and organization projects live under different paths. */
export async function projectUrl(
  env: DetectEnv,
  owner: string,
  projectNumber: number | null,
): Promise<string | null> {
  if (projectNumber === null) {
    return null;
  }
  const type = await env.run('gh', ['api', `users/${owner}`, '--jq', '.type']);
  const kind = type.code === 0 && type.stdout.trim() === 'Organization' ? 'orgs' : 'users';
  return `https://github.com/${kind}/${owner}/projects/${projectNumber}`;
}
