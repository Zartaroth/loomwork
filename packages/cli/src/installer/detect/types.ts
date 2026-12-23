import type { AgentTool } from '@loomwork/agents';

export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun' | 'uv';

export interface DetectedTool {
  readonly tool: AgentTool;
  readonly via: 'binary' | 'config';
}

export interface OrcaDetection {
  readonly found: boolean;
  /** The binary used to talk to Orca; never the bare `orca`. */
  readonly command: string | null;
  readonly via: 'env' | 'orca-ide' | 'shim' | null;
  /** `status` answered. */
  readonly running: boolean;
}

export interface GithubDetection {
  readonly installed: boolean;
  readonly authenticated: boolean;
  /** The token has the read-write `project` scope (not `read:project`). */
  readonly hasProjectScope: boolean;
}

export interface ExistingDetection {
  readonly loomwork: boolean;
  readonly legacyBacklog: boolean;
}

export interface Detection {
  readonly tools: readonly DetectedTool[];
  readonly orca: OrcaDetection;
  readonly github: GithubDetection;
  readonly existing: ExistingDetection;
  readonly packageManager: PackageManager | null;
}
