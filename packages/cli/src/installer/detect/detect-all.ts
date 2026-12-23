import type { DetectEnv } from './env.ts';
import { detectGithub } from './github.ts';
import { detectOrca } from './orca.ts';
import { detectExisting, detectPackageManager } from './project.ts';
import { detectTools } from './tools.ts';
import type { Detection } from './types.ts';

export async function detectAll(env: DetectEnv): Promise<Detection> {
  const [orca, github] = await Promise.all([detectOrca(env), detectGithub(env)]);
  return {
    tools: detectTools(env),
    orca,
    github,
    existing: detectExisting(env),
    packageManager: detectPackageManager(env),
  };
}
