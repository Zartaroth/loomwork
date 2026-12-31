import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { resolveTools, type AgentTool, type ResolvedTools } from '@loomwork/agents';
import { mergeRuleOf, type BacklogService, type MergeRule } from '@loomwork/core';
import type { TemplateVars } from '@loomwork/templates';

/** The repository root of the directory the CLI was invoked from (`INIT_CWD`). */
export function resolveRepoRoot(callerCwd: string): string {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: callerCwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return top === '' ? callerCwd : path.resolve(top);
  } catch {
    return callerCwd;
  }
}

function detectPackageManager(root: string): string {
  if (existsSync(path.join(root, 'pnpm-lock.yaml'))) {
    return 'pnpm';
  }
  if (existsSync(path.join(root, 'yarn.lock'))) {
    return 'yarn';
  }
  if (existsSync(path.join(root, 'bun.lock')) || existsSync(path.join(root, 'bun.lockb'))) {
    return 'bun';
  }
  return existsSync(path.join(root, 'package-lock.json')) ? 'npm' : 'pnpm';
}

export interface RosterTool {
  readonly role: string;
  readonly tool: string;
}

export interface AgentsContext {
  readonly root: string;
  /** The tool of each role in `roster`. */
  readonly roster: readonly RosterTool[];
  /** True when `--tools` replaced the usual selection for this run. */
  readonly toolsOverridden: boolean;
  readonly selection: ResolvedTools;
  readonly templateVars: TemplateVars;
  /** `workflow.merge`: who merges, which the generated instructions state. */
  readonly merge: MergeRule;
}

function parseFlagTools(raw: string | undefined): string[] | null {
  if (raw === undefined) {
    return null;
  }
  return raw
    .split(',')
    .map((tool) => tool.trim())
    .filter((tool) => tool !== '');
}

/** Reads the config and resolves root, tools (`--tools`, else roster plus `agents.tools`) and template vars. */
export async function loadAgentsContext(
  getService: () => BacklogService,
  callerCwd: string,
  toolsFlag: string | undefined,
): Promise<AgentsContext> {
  const config = await getService().getConfig();
  const root = resolveRepoRoot(callerCwd);
  const roster = Object.entries(config.roster).map(([role, entry]) => ({ role, tool: entry.tool }));
  const flagTools = parseFlagTools(toolsFlag);
  const selection = resolveTools({
    rosterTools: roster.map((entry) => entry.tool),
    configTools: config.agents?.tools ?? null,
    flagTools,
  });
  return {
    root,
    roster,
    toolsOverridden: flagTools !== null,
    selection,
    merge: mergeRuleOf(config),
    templateVars: {
      projectName: config.project.name,
      ticketPrefix: config.project.ticketPrefix,
      language: config.project.language,
      packageManager: detectPackageManager(root),
      date: new Date().toISOString().slice(0, 10),
    },
  };
}

export type { AgentTool };
