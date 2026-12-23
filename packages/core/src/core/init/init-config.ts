import {
  BacklogConfigSchema,
  BacklogError,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_TYPES,
  buildDefaultStatuses,
  type BacklogConfig,
  type PhaseConfig,
  type RosterConfig,
} from '../../domain/index.ts';
import {
  CURRENT_SCHEMA_VERSION,
  LOOMWORK_BRANCH,
  LOOMWORK_CONFIG_FILE,
} from '../../infra/index.ts';

/**
 * Options for `init`. Anything missing is filled with neutral defaults.
 */
export interface BacklogInitOptions {
  /** Project name; defaults to the repository folder name. */
  name?: string;
  /** Ticket id prefix (`^[A-Z][A-Z0-9]{1,9}$`); defaults to a value derived from the name. */
  prefix?: string;
  /** BCP 47 language tag (default `en`). */
  language?: string;
  /** Allowed areas (kebab-case); default `core, docs, repo`. */
  areas?: readonly string[];
  /** Phases; by default only one, `0 · Backlog`. */
  phases?: readonly PhaseConfig[];
  /** Tool/model roster per role; by default all set to `manual`. */
  roster?: RosterConfig;
  /** Agent targets to persist as `agents.tools` (omitted: the key is not written). */
  agentsTools?: readonly string[];
}

export const DEFAULT_MANUAL_ROSTER: RosterConfig = {
  orchestrator: { tool: 'manual' },
  builder: { tool: 'manual' },
  solver: { tool: 'manual' },
  runner: { tool: 'manual' },
};

function cloneRoster(roster: RosterConfig): RosterConfig {
  const cloned: RosterConfig = {};
  for (const [key, entry] of Object.entries(roster)) {
    cloned[key] = { ...entry };
  }
  return cloned;
}

export const DEFAULT_AREAS: readonly string[] = ['core', 'docs', 'repo'];

export const DEFAULT_PHASES: readonly PhaseConfig[] = [
  { id: 0, name: 'Backlog', description: 'Work waiting to be planned.' },
];

/**
 * Derives a ticket prefix from the project name: the initials of its words
 * (`fivold-platform` → `FP`); for a single word, its first letter plus the one from its second half
 * (`loomwork` → `LW`). It is a suggestion: `--prefix` replaces it.
 */
export function deriveTicketPrefix(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const firstLetterIdx = words.findIndex((w) => /^[A-Za-z]/.test(w));
  const usable = firstLetterIdx === -1 ? [] : words.slice(firstLetterIdx);
  let letters = '';
  if (usable.length >= 2) {
    letters = usable
      .slice(0, 4)
      .map((w) => w[0] ?? '')
      .join('');
  } else if (usable.length === 1) {
    const word = usable[0] ?? '';
    letters = word.length >= 4 ? `${word[0]}${word[Math.ceil(word.length / 2)]}` : word.slice(0, 2);
  }
  const prefix = letters.toUpperCase();
  return prefix.length >= 2 ? prefix : 'TK';
}

/**
 * Builds the configuration that `init` writes, validated against the `loomwork.yaml` v2 schema.
 */
export function buildBacklogConfig(options: BacklogInitOptions = {}): BacklogConfig {
  const name = options.name?.trim() || 'backlog';
  const language = options.language ?? 'en';
  const config: BacklogConfig = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    project: {
      name,
      ticketPrefix: options.prefix ?? deriveTicketPrefix(name),
      language,
    },
    phases: (options.phases ?? DEFAULT_PHASES).map((p) => ({ ...p })),
    statuses: buildDefaultStatuses(language),
    fields: {
      types: [...TICKET_TYPES],
      areas: [...(options.areas ?? DEFAULT_AREAS)],
      sizes: [...TICKET_SIZES],
      priorities: [...TICKET_PRIORITIES],
    },
    roles: {
      owner:
        'Full control of the backlog; the only human actor allowed to mark tickets done by hand.',
      orchestrator:
        'Orchestrator: creates, edits, assigns, approves/rejects proposals, approves plans and requests changes.',
      worker:
        'Running agent: moves its own ticket (start, plan-submit, block, unblock, review), writes plan/log/report and proposes subtickets.',
      system: 'Automatic sync: marks a ticket done when its linked PR is merged.',
    },
    roster: cloneRoster(options.roster ?? DEFAULT_MANUAL_ROSTER),
    github: {
      owner: null,
      repo: null,
      projectNumber: null,
      projectId: null,
      fieldIds: {},
    },
    orca: {},
    ...(options.agentsTools === undefined ? {} : { agents: { tools: [...options.agentsTools] } }),
  };

  const validation = BacklogConfigSchema.safeParse(config);
  if (!validation.success) {
    const detail = validation.error.issues
      .map((issue) => `${issue.path.join('.') || 'valor'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('VALIDATION_ERROR', `Invalid init options: ${detail}`);
  }
  return validation.data;
}

/**
 * README written at the root of the `loomwork` orphan branch.
 */
export const DEFAULT_BACKLOG_README = `# Branch \`${LOOMWORK_BRANCH}\` — do not edit by hand

This orphan branch stores the source of truth for the project tickets
(\`tickets/<PREFIX>-NNNN.md\`), the configuration (\`${LOOMWORK_CONFIG_FILE}\`) and the counter
(\`next-id\`). It shares no history with \`develop\` or \`main\`, and must never be
merged into other branches.

## Single write rule

**Do not edit these files directly.** Every change must go through the CLI or the
\`@loomwork/core\` API:

\`\`\`bash
loomwork board
loomwork list
loomwork show <PREFIX>-0001
loomwork check
\`\`\`

The core validates schemas, dependencies, the state machine and role permissions,
serializes writes through \`.lock\` and records an auditable commit for each
operation.
`;
