import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { TemplateVars } from '@loomwork/templates';
import {
  OUTPUT_PATHS,
  generateAgentFiles,
  mergeAiderConfig,
  hasGeneratedHeader,
  type AgentTool,
  type GeneratedFile,
  type MergeRule,
} from '../generator/index.ts';
import { scanGeneratedFiles } from './scan.ts';

export interface PlanInput {
  readonly root: string;
  readonly tools: readonly AgentTool[];
  readonly templateVars?: Partial<TemplateVars>;
  /** `workflow.merge`: who merges; `owner` when omitted. */
  readonly merge?: MergeRule;
}

export interface SyncPlan {
  /** The generated files that do not exist yet. */
  readonly missing: readonly GeneratedFile[];
  /** Generated files that exist with other content, and carry the header (or are `AGENTS.md`). */
  readonly drifted: readonly GeneratedFile[];
  readonly unchanged: readonly GeneratedFile[];
  /** Targets that exist without the header: the project's own files. */
  readonly conflicts: readonly GeneratedFile[];
  /** Header-less `CLAUDE.md`/`GEMINI.md` that already import `AGENTS.md`: the project's, satisfied. */
  readonly kept: readonly GeneratedFile[];
  /** Generated files no selected tool produces any more. */
  readonly stale: readonly string[];
}

function readIfExists(file: string): string | null {
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

/**
 * `AGENTS.md` and `.aider.conf.yml` are the project's files that Loomwork edits in place;
 * every other target is replaced only when it carries the generated header. An aider
 * config that cannot be merged stays a conflict.
 */
function isOwnedByLoomwork(target: string, current: string): boolean {
  if (target === OUTPUT_PATHS.agentsMd) {
    return true;
  }
  if (target === OUTPUT_PATHS.aiderConfig) {
    return mergeAiderConfig(current) !== null;
  }
  return hasGeneratedHeader(current);
}

const IMPORT_TARGETS: readonly string[] = [OUTPUT_PATHS.claudeMd, OUTPUT_PATHS.geminiMd];

/** A project's own `CLAUDE.md`/`GEMINI.md` with a line that is exactly `@AGENTS.md`. */
function importsAgentsMd(target: string, current: string): boolean {
  return (
    IMPORT_TARGETS.includes(target) &&
    current.split(/\r?\n/).some((line) => line.trim() === '@AGENTS.md')
  );
}

/** Compares what the generator would write with what is on disk. Reads only. */
export function planSync(input: PlanInput): SyncPlan {
  const agentsMd = readIfExists(path.join(input.root, OUTPUT_PATHS.agentsMd));
  const files = generateAgentFiles({
    tools: input.tools,
    agentsMd,
    aiderConfig: readIfExists(path.join(input.root, OUTPUT_PATHS.aiderConfig)),
    templateVars: input.templateVars,
    merge: input.merge,
  });
  const missing: GeneratedFile[] = [];
  const drifted: GeneratedFile[] = [];
  const unchanged: GeneratedFile[] = [];
  const conflicts: GeneratedFile[] = [];
  const kept: GeneratedFile[] = [];
  for (const file of files) {
    const current = readIfExists(path.join(input.root, file.path));
    if (current === null) {
      missing.push(file);
    } else if (current === file.content) {
      unchanged.push(file);
    } else if (isOwnedByLoomwork(file.path, current)) {
      drifted.push(file);
    } else if (importsAgentsMd(file.path, current)) {
      kept.push(file);
    } else {
      conflicts.push(file);
    }
  }
  const produced = new Set(files.map((file) => file.path));
  const stale = scanGeneratedFiles(input.root).filter((rel) => !produced.has(rel));
  return { missing, drifted, unchanged, conflicts, kept, stale };
}
