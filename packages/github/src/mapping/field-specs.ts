import { getStatusColumnLabel, resolveStatusLanguage } from '@loomwork/core';
import type {
  BacklogConfig,
  Epic,
  EpicFrontmatter,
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

export const NO_PHASE_OPTION = 'No phase';
export const NO_EPIC_OPTION = 'No epic';

const NO_PHASE_OPTIONS = {
  en: 'No phase',
  es: 'Sin fase',
} as const;

const NO_EPIC_OPTIONS = {
  en: 'No epic',
  es: 'Sin épica',
} as const;

export type ProjectFieldKey = 'state' | 'phase' | 'role' | 'size' | 'priority' | 'areas' | 'epic';

export type ProjectFieldNames = Record<ProjectFieldKey, string>;

export const PROJECT_FIELD_NAMES: ProjectFieldNames = {
  state: 'State',
  phase: 'Phase',
  role: 'Role',
  size: 'Size',
  priority: 'Priority',
  areas: 'Areas',
  epic: 'Epic',
};

const PROJECT_FIELD_NAMES_ES: ProjectFieldNames = {
  state: 'Estado',
  phase: 'Fase',
  role: 'Rol',
  size: 'Tamaño',
  priority: 'Prioridad',
  areas: 'Áreas',
  epic: 'Épica',
};

export function getProjectFieldNames(language?: string | null): ProjectFieldNames {
  return resolveStatusLanguage(language) === 'es' ? PROJECT_FIELD_NAMES_ES : PROJECT_FIELD_NAMES;
}

export function getNoPhaseOption(language?: string | null): string {
  return NO_PHASE_OPTIONS[resolveStatusLanguage(language)];
}

export function getNoEpicOption(language?: string | null): string {
  return NO_EPIC_OPTIONS[resolveStatusLanguage(language)];
}

export function formatEpicOptionName(epic: Epic | EpicFrontmatter): string {
  const fm = 'frontmatter' in epic ? epic.frontmatter : epic;
  return `${fm.id} · ${fm.title}`;
}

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

export function formatPhaseName(phase: PhaseConfig, language?: string | null): string {
  const prefix = resolveStatusLanguage(language) === 'es' ? 'Fase' : 'Phase';
  return `${prefix} ${phase.id} · ${phase.name}`;
}

export function formatPhaseForTicket(
  phaseId: TicketFrontmatter['phase'],
  config: BacklogConfig,
): string {
  const language = config.project.language;
  if (phaseId === null) {
    return getNoPhaseOption(language);
  }
  const found = config.phases.find((p) => p.id === phaseId);
  if (found) {
    return formatPhaseName(found, language);
  }
  const prefix = resolveStatusLanguage(language) === 'es' ? 'Fase' : 'Phase';
  return `${prefix} ${phaseId}`;
}

export function formatStatusColumn(status: TicketStatus, config: BacklogConfig): string {
  return getStatusColumnLabel(status, config);
}

export function buildExpectedRepoLabels(config: BacklogConfig): GitHubLabel[] {
  const labels: GitHubLabel[] = [];

  for (const type of config.fields.types) {
    labels.push({
      name: `type:${type}`,
      color: TYPE_LABEL_COLORS[type],
      description: `Ticket type: ${type}`,
    });
  }

  labels.push({
    name: 'type:epic',
    color: '5319e7',
    description: 'Epic parent issue',
  });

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
    `type:${ticket.type}`,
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

export function buildExpectedProjectFieldSpecs(
  config: BacklogConfig,
  epics: readonly Epic[] = [],
): ProjectFieldSpec[] {
  const language = config.project.language;
  const fieldNames = getProjectFieldNames(language);

  const statusOptions: GitHubSingleSelectOptionInput[] = config.statuses.map((s) => ({
    name: s.column,
    color: STATUS_OPTION_COLORS[s.id],
    description: s.description,
  }));

  const phaseOptions: GitHubSingleSelectOptionInput[] = [
    ...config.phases.map((p) => ({
      name: formatPhaseName(p, language),
      color: PHASE_OPTION_COLORS[p.id] ?? 'GRAY',
      description: p.description,
    })),
    {
      name: getNoPhaseOption(language),
      color: 'GRAY',
      description: 'Tickets without an assigned phase',
    },
  ];

  const roleOptions: GitHubSingleSelectOptionInput[] = resolveConfiguredRoles(config).map(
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
    description: `Priority ${p}`,
  }));

  const openEpics = epics.filter((e) => e.frontmatter.status === 'open');
  const epicOptions: GitHubSingleSelectOptionInput[] = [
    {
      name: getNoEpicOption(language),
      color: 'GRAY',
      description: 'Tickets without an assigned epic',
    },
    ...openEpics.map((epic) => ({
      name: formatEpicOptionName(epic),
      color: 'PURPLE' as const,
      description: epic.frontmatter.title,
    })),
  ];

  return [
    {
      key: 'state',
      name: fieldNames.state,
      dataType: 'SINGLE_SELECT',
      options: statusOptions,
    },
    {
      key: 'phase',
      name: fieldNames.phase,
      dataType: 'SINGLE_SELECT',
      options: phaseOptions,
    },
    {
      key: 'role',
      name: fieldNames.role,
      dataType: 'SINGLE_SELECT',
      options: roleOptions,
    },
    {
      key: 'size',
      name: fieldNames.size,
      dataType: 'SINGLE_SELECT',
      options: sizeOptions,
    },
    {
      key: 'priority',
      name: fieldNames.priority,
      dataType: 'SINGLE_SELECT',
      options: priorityOptions,
    },
    {
      key: 'areas',
      name: fieldNames.areas,
      dataType: 'TEXT',
    },
    {
      key: 'epic',
      name: fieldNames.epic,
      dataType: 'SINGLE_SELECT',
      options: epicOptions,
    },
  ];
}
