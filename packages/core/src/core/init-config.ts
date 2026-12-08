import { BacklogConfigSchema } from '../domain/schema.ts';
import { BacklogError } from '../domain/errors.ts';
import { buildDefaultStatuses } from '../domain/status-labels.ts';
import {
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_TYPES,
  type BacklogConfig,
  type PhaseConfig,
  type RosterConfig,
} from '../domain/types.ts';
import {
  CURRENT_SCHEMA_VERSION,
  LOOMWORK_BRANCH,
  LOOMWORK_CONFIG_FILE,
} from '../infra/storage-constants.ts';

/**
 * Opciones de `init`. Todo lo que falte se rellena con valores neutros.
 */
export interface BacklogInitOptions {
  /** Nombre del proyecto; por defecto, el nombre de la carpeta del repositorio. */
  name?: string;
  /** Prefijo de los ids de ticket (`^[A-Z][A-Z0-9]{1,9}$`); por defecto, derivado del nombre. */
  prefix?: string;
  /** Etiqueta de idioma BCP 47 (por defecto `en`). */
  language?: string;
  /** Áreas permitidas (kebab-case); por defecto `core, docs, repo`. */
  areas?: readonly string[];
  /** Fases; por defecto una sola, `0 · Backlog`. */
  phases?: readonly PhaseConfig[];
  /** Roster de herramientas/modelos por rol; por defecto todos en `manual`. */
  roster?: RosterConfig;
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
  { id: 0, name: 'Backlog', description: 'Trabajo pendiente de planificar.' },
];

/**
 * Deriva un prefijo de ticket del nombre del proyecto: iniciales de sus palabras
 * (`fivold-platform` → `FP`); si es una sola palabra, su inicial más la de su segunda mitad
 * (`loomwork` → `LW`). Es una sugerencia: `--prefix` la sustituye.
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
 * Construye la configuración que escribe `init`, validada con el esquema de `loomwork.yaml` v2.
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
 * README escrito en la raíz de la rama huérfana `loomwork`.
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
pnpm lw board
pnpm lw list
pnpm lw show <PREFIJO>-0001
pnpm lw check
\`\`\`

The core validates schemas, dependencies, the state machine and role permissions,
serializes writes through \`.lock\` and records an auditable commit for each
operation.
`;
