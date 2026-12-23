export interface PackagedPlugin {
  readonly id: string;
  readonly version: string;
  readonly outDir: string;
  readonly capabilities: readonly string[];
}

/** What the installer needs to build the plugin folder; the real one wraps `orca package`. */
export interface OrcaPort {
  packagePlugin(input: { readonly root: string; readonly outDir: string }): PackagedPlugin;
}

export type PluginOutcome =
  | { readonly status: 'installed'; readonly version: string }
  | { readonly status: 'already-installed' }
  | {
      readonly status: 'approval-required';
      /** The exact command the Owner runs to approve. The installer never runs it. */
      readonly approveCommand: string;
      readonly access: readonly string[];
    }
  | { readonly status: 'failed'; readonly reason: string }
  | { readonly status: 'skipped'; readonly reason: string };

export type AutomationOutcome =
  | { readonly status: 'created' }
  | { readonly status: 'exists' }
  | { readonly status: 'declined' }
  | { readonly status: 'disabled' }
  | { readonly status: 'failed'; readonly reason: string }
  | { readonly status: 'skipped'; readonly reason: string };

export interface OrcaSetup {
  readonly plugin: PluginOutcome | null;
  readonly automation: AutomationOutcome | null;
}

/** The tool and model that run the automation's agent. */
export interface Runner {
  readonly tool: string;
  readonly model?: string;
  readonly effort?: string;
}
