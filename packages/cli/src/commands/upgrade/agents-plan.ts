import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { planSync } from '@loomwork/agents';
import type { BacklogService } from '@loomwork/core';
import { loadAgentsContext } from '../agents/context.ts';
import { unifiedDiff } from './diff.ts';
import type { AgentChange } from './types.ts';

export interface AgentsPlan {
  readonly root: string;
  readonly changes: readonly AgentChange[];
  readonly conflicts: readonly string[];
}

/** What `agents sync` would do for the configured tools, with a diff for updated files. */
export async function planAgents(
  getService: () => BacklogService,
  callerCwd: string,
): Promise<AgentsPlan> {
  const context = await loadAgentsContext(getService, callerCwd, undefined);
  const plan = planSync({
    root: context.root,
    tools: context.selection.tools,
    templateVars: context.templateVars,
    merge: context.merge,
  });
  const read = (rel: string): string => {
    const target = path.join(context.root, rel);
    return existsSync(target) ? readFileSync(target, 'utf8') : '';
  };
  return {
    root: context.root,
    changes: [
      ...plan.missing.map((file) => ({ path: file.path, kind: 'created' as const, diff: null })),
      ...plan.drifted.map((file) => ({
        path: file.path,
        kind: 'updated' as const,
        diff: unifiedDiff(file.path, read(file.path), file.content),
      })),
      ...plan.stale.map((rel) => ({ path: rel, kind: 'removed' as const, diff: null })),
    ],
    conflicts: plan.conflicts.map((file) => file.path),
  };
}
