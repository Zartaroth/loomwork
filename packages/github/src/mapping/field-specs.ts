import { getStatusColumnLabel } from '@loomwork/core';
import type {
  BacklogConfig,
  PhaseConfig,
  TicketFrontmatter,
  TicketPriority,
  TicketSize,
  TicketStatus,
  TicketType,
} from '@loomwork/core';
import type {
  GitHubLabel,
  GitHubSingleSelectOptionInput,
  ProjectOptionColor,
} from '../port/index.ts';

export const NO_PHASE_OPTION = 'Sin fase';
// Spanish on purpose: GitHub Project field and option names (incl. NO_PHASE_OPTION); renaming creates new remote fields/options.
export const PROJECT_FIELD_NAMES = {
  estado: 'Estado',
  fase: 'Fase',
  agente: 'Agente',
  tamano: 'Tamaño',
  prioridad: 'Prioridad',
  areas: 'Áreas',
} as const;

export type ProjectFieldKey = keyof typeof PROJECT_FIELD_NAMES;

const STATUS_OPTION_COLORS: Record<TicketStatus, ProjectOptionColor> = {
  proposed: 'PURPLE',
  backlog: 'GRAY',
  ready: 'BLUE',
  planning: 'BLUE',
  'plan-review': 'ORANGE',
  'in-progress': 'YELLOW',
  blocked: 'RED',
  'in-review': 'ORANGE',
  done: 'GREEN',
  discarded: 'PINK',
};

const PHASE_OPTION_COLORS: readonly ProjectOptionColor[] = [
  'GRAY',
  'BLUE',
  'GREEN',
  'YELLOW',
  'ORANGE',
  'PURPLE',
];

const ROLE_OPTION_COLORS: Record<string, ProjectOptionColor> = {
  builder: 'BLUE',
  solver: 'PURPLE',
  runner: 'GREEN',
  orchestrator: 'ORANGE',
  owner: 'PINK',
};

const SIZE_OPTION_COLORS: Record<TicketSize, ProjectOptionColor> = {
  S: 'GREEN',
  M: 'BLUE',
  L: 'ORANGE',
  XL: 'RED',
};

const PRIORITY_OPTION_COLORS: Record<TicketPriority, ProjectOptionColor> = {
  alta: 'RED',
  media: 'YELLOW',
  baja: 'GRAY',
};

const TYPE_LABEL_COLORS: Record<TicketType, string> = {
  feature: '0e8a16',
  bug: 'd73a4a',
  fix: 'e99695',
  chore: 'bfd4f2',
  docs: '0075ca',
  spike: 'd4c5f9',
};

const ROLE_LABEL_COLORS: Record<string, string> = {
  builder: '1d76db',
  solver: '5319e7',
  runner: '0e8a16',
  orchestrator: 'd93f0b',
  owner: 'fbca04',
};

function resolveConfiguredRoles(config: BacklogConfig): string[] {
  const keys = Object.keys(config.roster);
  if (!keys.includes('owner')) {
    keys.push('owner');
  }
  return keys;
}

export function formatPhaseName(phase: PhaseConfig): string {
  return `Fase ${phase.id} · ${phase.name}`;
}

export function formatPhaseForTicket(
  phaseId: TicketFrontmatter['phase'],
  config: BacklogConfig,
): string {
  if (phaseId === null) {
    return NO_PHASE_OPTION;
  }
  const found = config.phases.find((p) => p.id === phaseId);
  return found ? formatPhaseName(found) : `Fase ${phaseId}`;
}

export function formatStatusColumn(status: TicketStatus, config: BacklogConfig): string {
  return getStatusColumnLabel(status, config);
}

export function buildExpectedRepoLabels(config: BacklogConfig): GitHubLabel[] {
  const labels: GitHubLabel[] = [];

  for (const type of config.fields.types) {
    labels.push({
      name: `tipo:${type}`,
      color: TYPE_LABEL_COLORS[type],
      description: `Ticket type: ${type}`,
    });
  }

  for (const area of config.fields.areas) {
    labels.push({
      name: `area:${area}`,
      color: 'ededed',
      description: `Monorepo area: ${area}`,
    });
  }

  for (const role of resolveConfiguredRoles(config)) {
    labels.push({
      name: `role:${role}`,
      color: ROLE_LABEL_COLORS[role] ?? '6e7781',
      description: `Assigned role: ${role}`,
    });
  }

  return labels;
}

export function buildTicketLabels(ticket: TicketFrontmatter): string[] {
  const set = new Set<string>([
    `tipo:${ticket.type}`,
    ...ticket.area.map((a) => `area:${a}`),
    `role:${ticket.role}`,
  ]);
  return [...set].sort((a, b) => a.localeCompare(b));
}

export interface ProjectFieldSpec {
  key: ProjectFieldKey;
  name: string;
  dataType: 'SINGLE_SELECT' | 'TEXT';
  options?: readonly GitHubSingleSelectOptionInput[];
}

export function buildExpectedProjectFieldSpecs(config: BacklogConfig): ProjectFieldSpec[] {
  const statusOptions: GitHubSingleSelectOptionInput[] = config.statuses.map((s) => ({
    name: s.column,
    color: STATUS_OPTION_COLORS[s.id],
    description: s.description,
  }));

  const phaseOptions: GitHubSingleSelectOptionInput[] = [
    ...config.phases.map((p) => ({
      name: formatPhaseName(p),
      color: PHASE_OPTION_COLORS[p.id] ?? 'GRAY',
      description: p.description,
    })),
    {
      name: NO_PHASE_OPTION,
      color: 'GRAY',
      description: 'Tickets without an assigned phase',
    },
  ];

  const agentOptions: GitHubSingleSelectOptionInput[] = resolveConfiguredRoles(config).map(
    (role) => ({
      name: role,
      color: ROLE_OPTION_COLORS[role] ?? 'GRAY',
      description: `Role ${role}`,
    }),
  );

  const sizeOptions: GitHubSingleSelectOptionInput[] = config.fields.sizes.map((s) => ({
    name: s,
    color: SIZE_OPTION_COLORS[s],
    description: `Size ${s}`,
  }));

  const priorityOptions: GitHubSingleSelectOptionInput[] = config.fields.priorities.map((p) => ({
    name: p,
    color: PRIORITY_OPTION_COLORS[p],
    description: `Prioridad ${p}`,
  }));

  return [
    {
      key: 'estado',
      name: PROJECT_FIELD_NAMES.estado,
      dataType: 'SINGLE_SELECT',
      options: statusOptions,
    },
    {
      key: 'fase',
      name: PROJECT_FIELD_NAMES.fase,
      dataType: 'SINGLE_SELECT',
      options: phaseOptions,
    },
    {
      key: 'agente',
      name: PROJECT_FIELD_NAMES.agente,
      dataType: 'SINGLE_SELECT',
      options: agentOptions,
    },
    {
      key: 'tamano',
      name: PROJECT_FIELD_NAMES.tamano,
      dataType: 'SINGLE_SELECT',
      options: sizeOptions,
    },
    {
      key: 'prioridad',
      name: PROJECT_FIELD_NAMES.prioridad,
      dataType: 'SINGLE_SELECT',
      options: priorityOptions,
    },
    {
      key: 'areas',
      name: PROJECT_FIELD_NAMES.areas,
      dataType: 'TEXT',
    },
  ];
}
