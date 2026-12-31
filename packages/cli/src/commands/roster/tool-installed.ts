import path from 'node:path';
import { resolveTools } from '@loomwork/agents';
import { createRealDetectEnv, detectTools, type DetectEnv } from '../../installer/detect/index.ts';

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Answers "is this roster tool on this machine?" with one scan of the PATH and config folders. */
export function createInstalledCheck(
  root: string,
  env: NodeJS.ProcessEnv,
  real: DetectEnv = createRealDetectEnv(root, env),
): (tool: string) => boolean {
  // A folder inside the repository proves nothing: `agents sync` writes `.cursor/`, `.windsurf/`
  // and `.aider.conf.yml` itself. Only the binaries and the user's own config count.
  const detectEnv: DetectEnv = {
    ...real,
    exists: (target) => !isInside(root, target) && real.exists(target),
  };
  const found = new Set<string>(detectTools(detectEnv).map((item) => item.tool));
  return (tool) => {
    const name = tool.trim().toLowerCase();
    if (name === 'manual') {
      return true;
    }
    const [target] = resolveTools({ rosterTools: [name] }).tools;
    return target !== undefined && found.has(target);
  };
}

export function notInstalledWarning(role: string, tool: string): string {
  return `${tool} is not installed on this machine, so the next dispatch of "${role}" will fail until you install it.`;
}
