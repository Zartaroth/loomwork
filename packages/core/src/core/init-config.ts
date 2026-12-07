import { BacklogConfigSchema } from '../domain/schema.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  AGENT_NAMES,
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
  return {
    orchestrator: { ...roster.orchestrator },
    builder: { ...roster.builder },
    solver: { ...roster.solver },
    runner: { ...roster.runner },
  };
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
 * Construye la configuración que escribe `init`, validada con el esquema de `loomwork.yaml` v1.
 */
export function buildBacklogConfig(options: BacklogInitOptions = {}): BacklogConfig {
  const name = options.name?.trim() || 'backlog';
  const config: BacklogConfig = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    project: {
      name,
      ticketPrefix: options.prefix ?? deriveTicketPrefix(name),
      language: options.language ?? 'en',
    },
    phases: (options.phases ?? DEFAULT_PHASES).map((p) => ({ ...p })),
    statuses: [
      {
        id: 'propuesta',
        column: 'Propuestas',
        description: 'Un worker la ha pedido; espera aprobación de opus o del titular.',
      },
      {
        id: 'backlog',
        column: 'Backlog',
        description: 'Aceptado, pendiente de preparar su spec o dependencias.',
      },
      {
        id: 'listo',
        column: 'Listo',
        description: 'Spec completa y dependencias hechas; listo para despachar.',
      },
      {
        id: 'en-curso',
        column: 'En curso',
        description: 'Un worker está trabajando actualmente en el ticket.',
      },
      {
        id: 'bloqueado',
        column: 'Bloqueado',
        description: 'Parado con motivo obligatorio.',
      },
      {
        id: 'en-revision',
        column: 'En revisión',
        description: 'PR abierto, esperando la revisión de opus.',
      },
      {
        id: 'hecho',
        column: 'Hecho',
        description: 'PR fusionado o trabajo cerrado por el titular.',
      },
      {
        id: 'descartado',
        column: 'Descartado',
        description: 'No se hará, con motivo obligatorio.',
      },
    ],
    fields: {
      types: [...TICKET_TYPES],
      areas: [...(options.areas ?? DEFAULT_AREAS)],
      agents: [...AGENT_NAMES],
      sizes: [...TICKET_SIZES],
      priorities: [...TICKET_PRIORITIES],
    },
    roles: {
      titular: 'Control total del backlog, único actor humano autorizado a marcar hecho a mano.',
      opus: 'Coordinador: crea, edita, asigna, aprueba/rechaza propuestas y solicita cambios.',
      worker:
        'Agente en ejecución: mueve su propio ticket (start, block, unblock, review), comenta y propone subtickets.',
      sistema: 'Sincronización automática: marca hecho cuando el PR enlazado está fusionado.',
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
    throw new BacklogError('VALIDATION_ERROR', `Opciones de init inválidas: ${detail}`);
  }
  return validation.data;
}

/**
 * README escrito en la raíz de la rama huérfana `loomwork`.
 */
export const DEFAULT_BACKLOG_README = `# Rama \`${LOOMWORK_BRANCH}\` — no editar a mano

Esta rama huérfana almacena la fuente de verdad de los tickets del proyecto
(\`tickets/<PREFIJO>-NNNN.md\`), la configuración (\`${LOOMWORK_CONFIG_FILE}\`) y el contador
(\`next-id\`). No comparte historia con \`develop\` ni con \`main\`, y nunca debe
fusionarse en otras ramas.

## Regla de escritura única

**No edites estos ficheros directamente.** Todo cambio debe pasar por la CLI o la
API de \`@loomwork/core\`:

\`\`\`bash
pnpm lw board
pnpm lw list
pnpm lw show <PREFIJO>-0001
pnpm lw check
\`\`\`

El núcleo valida esquemas, dependencias, máquina de estados y permisos por rol,
serializa escrituras mediante \`.lock\` y registra un commit auditable por cada
operación.
`;
