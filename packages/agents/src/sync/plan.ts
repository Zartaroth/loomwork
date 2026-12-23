import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { TemplateVars } from '@loomwork/templates';
import {
  OUTPUT_PATHS,
  generateAgentFiles,
  hasGeneratedHeader,
  type AgentTool,
  type GeneratedFile,
} from '../generator/index.ts';
import { scanGeneratedFiles } from './scan.ts';

export interface PlanInput {
  readonly root: string;
  readonly tools: readonly AgentTool[];
  readonly templateVars?: Partial<TemplateVars>;
}

export interface SyncPlan {
  /** The generated files that do not exist yet. */
  readonly missing: readonly GeneratedFile[];
  /** Generated files that exist with other content, and carry the header (or are `AGENTS.md`). */
  readonly drifted: readonly GeneratedFile[];
  readonly unchanged: readonly GeneratedFile[];
  /** Targets that exist without the header: the project's own files. */
  readonly conflicts: readonly GeneratedFile[];
  /** Generated files no selected tool produces any more. */
  readonly stale: readonly string[];
}

function readIfExists(file: string): string | null {
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

/** Compares what the generator would write with what is on disk. Reads only. */
export function planSync(input: PlanInput): SyncPlan {
  const agentsMd = readIfExists(path.join(input.root, OUTPUT_PATHS.agentsMd));
  const files = generateAgentFiles({
    tools: input.tools,
    agentsMd,
    templateVars: input.templateVars,
  });
  const missing: GeneratedFile[] = [];
  const drifted: GeneratedFile[] = [];
  const unchanged: GeneratedFile[] = [];
  const conflicts: GeneratedFile[] = [];
  for (const file of files) {
    const current = readIfExists(path.join(input.root, file.path));
    if (current === null) {
      missing.push(file);
    } else if (current === file.content) {
      unchanged.push(file);
    } else if (file.path === OUTPUT_PATHS.agentsMd || hasGeneratedHeader(current)) {
      drifted.push(file);
    } else {
      conflicts.push(file);
    }
  }
  const produced = new Set(files.map((file) => file.path));
  const stale = scanGeneratedFiles(input.root).filter((rel) => !produced.has(rel));
  return { missing, drifted, unchanged, conflicts, stale };
}
