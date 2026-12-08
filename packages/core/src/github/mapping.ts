import { parsePlanTasks } from '../domain/sections.ts';
import { getStatusColumnLabel } from '../domain/status-labels.ts';
import type {
  BacklogConfig,
  PhaseConfig,
  Ticket,
  TicketFrontmatter,
  TicketPriority,
  TicketSize,
  TicketStatus,
  TicketType,
} from '../domain/types.ts';
import type {
  GitHubIssue,
  GitHubIssueUpdateInput,
  GitHubLabel,
  GitHubProjectField,
  GitHubProjectItem,
  GitHubSingleSelectOptionInput,
  ProjectOptionColor,
} from './port.ts';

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

/** GitHub Project title: `github.projectTitle` or `<project.name> · Backlog`. */
export function resolveGithubProjectTitle(config: BacklogConfig): string {
  return config.github.projectTitle ?? `${config.project.name} · Backlog`;
}

export function parseGitHubRemoteUrl(remoteUrl: string): { owner: string; repo: string } | null {
  const trimmed = remoteUrl.trim();
  const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(trimmed);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  return { owner: match[1], repo: match[2] };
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

export function formatIssueTitle(ticket: TicketFrontmatter): string {
  return `[${ticket.id}] ${ticket.title}`;
}

export function formatIssueBody(ticket: Ticket, owner: string, repo: string): string {
  const id = ticket.frontmatter.id;
  const fileUrl = `https://github.com/${owner}/${repo}/blob/backlog/tickets/${id}.md`;
  const header = [
    `> **Read-only mirror of the backlog (\`${id}\`).**`,
    `> This issue is edited only from [\`tickets/${id}.md\`](${fileUrl}) on the \`backlog\` branch.`,
    `> Any change made directly on GitHub will be overwritten on the next sync.`,
  ].join('\n');

  const spec = ticket.sections.spec.replace(/\r\n/g, '\n').trim();
  const planStats = parsePlanTasks(ticket.sections.plan).stats;
  const progressLine = `Plan: ${planStats.done}/${planStats.total} tasks`;
  const parts = [header, '---'];
  if (spec.length > 0) {
    parts.push(spec);
  }
  parts.push(progressLine);
  return parts.join('\n\n');
}

export function normalizeMarkdownForCompare(text: string): string {
  return text.replace(/\r\n/g, '\n').trimEnd();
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

export function getExpectedIssueState(status: TicketStatus): {
  state: 'open' | 'closed';
  stateReason?: 'completed' | 'not_planned';
} {
  if (status === 'done') {
    return { state: 'closed', stateReason: 'completed' };
  }
  if (status === 'discarded') {
    return { state: 'closed', stateReason: 'not_planned' };
  }
  return { state: 'open' };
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

export interface DesiredIssueSnapshot {
  title: string;
  body: string;
  labels: string[];
  milestoneNumber: number | null;
  state: 'open' | 'closed';
  stateReason?: 'completed' | 'not_planned';
}

export function buildDesiredIssueSnapshot(
  ticket: Ticket,
  owner: string,
  repo: string,
  milestoneNumberByPhase: ReadonlyMap<number, number>,
): DesiredIssueSnapshot {
  const fm = ticket.frontmatter;
  const expectedState = getExpectedIssueState(fm.status);
  return {
    title: formatIssueTitle(fm),
    body: formatIssueBody(ticket, owner, repo),
    labels: buildTicketLabels(fm),
    milestoneNumber: fm.phase !== null ? (milestoneNumberByPhase.get(fm.phase) ?? null) : null,
    state: expectedState.state,
    ...(expectedState.stateReason ? { stateReason: expectedState.stateReason } : {}),
  };
}

export function computeIssueDiff(
  existing: GitHubIssue,
  desired: DesiredIssueSnapshot,
): GitHubIssueUpdateInput | null {
  const patch: GitHubIssueUpdateInput = {};
  let hasChanges = false;

  if (existing.title !== desired.title) {
    patch.title = desired.title;
    hasChanges = true;
  }

  if (normalizeMarkdownForCompare(existing.body) !== normalizeMarkdownForCompare(desired.body)) {
    patch.body = desired.body;
    hasChanges = true;
  }

  const existingLabels = [...existing.labels].sort((a, b) => a.localeCompare(b));
  if (
    existingLabels.length !== desired.labels.length ||
    existingLabels.some((label, idx) => label !== desired.labels[idx])
  ) {
    patch.labels = desired.labels;
    hasChanges = true;
  }

  if (existing.milestoneNumber !== desired.milestoneNumber) {
    patch.milestoneNumber = desired.milestoneNumber;
    hasChanges = true;
  }

  if (existing.state !== desired.state) {
    patch.state = desired.state;
    patch.stateReason = desired.state === 'open' ? 'reopened' : desired.stateReason;
    hasChanges = true;
  } else if (
    desired.state === 'closed' &&
    desired.stateReason &&
    existing.stateReason !== desired.stateReason
  ) {
    patch.state = 'closed';
    patch.stateReason = desired.stateReason;
    hasChanges = true;
  }

  return hasChanges ? patch : null;
}

export interface DesiredProjectFieldUpdate {
  fieldKey: ProjectFieldKey;
  fieldName: string;
  fieldId: string;
  value: { singleSelectOptionId: string } | { text: string };
  displayValue: string;
}

export function computeProjectItemFieldUpdates(
  ticket: TicketFrontmatter,
  config: BacklogConfig,
  fieldsByName: ReadonlyMap<string, GitHubProjectField>,
  existingItem: GitHubProjectItem | null,
): DesiredProjectFieldUpdate[] {
  const updates: DesiredProjectFieldUpdate[] = [];
  const currentByFieldName = new Map(
    (existingItem?.fieldValues ?? []).map((fv) => [fv.fieldName, fv]),
  );

  const desiredSingleSelects: Array<{
    key: Exclude<ProjectFieldKey, 'areas'>;
    name: string;
    optionName: string;
  }> = (
    [
      ['estado', formatStatusColumn(ticket.status, config)],
      ['fase', formatPhaseForTicket(ticket.phase, config)],
      ['agente', ticket.role],
      ['tamano', ticket.size],
      ['prioridad', ticket.priority],
    ] as const
  ).map(([key, optionName]) => ({ key, name: PROJECT_FIELD_NAMES[key], optionName }));

  for (const desired of desiredSingleSelects) {
    const field = fieldsByName.get(desired.name);
    if (!field || field.dataType !== 'SINGLE_SELECT') {
      continue;
    }
    const option = field.options.find((opt) => opt.name === desired.optionName);
    if (!option) {
      continue;
    }
    const current = currentByFieldName.get(desired.name);
    if (current?.kind === 'single_select' && current.optionId === option.id) {
      continue;
    }
    updates.push({
      fieldKey: desired.key,
      fieldName: desired.name,
      fieldId: field.id,
      value: { singleSelectOptionId: option.id },
      displayValue: option.name,
    });
  }

  const areasField = fieldsByName.get(PROJECT_FIELD_NAMES.areas);
  if (areasField && areasField.dataType === 'TEXT') {
    const desiredText = ticket.area.join(', ');
    const current = currentByFieldName.get(PROJECT_FIELD_NAMES.areas);
    const currentText = current?.kind === 'text' ? (current.text ?? '') : '';
    if (currentText !== desiredText) {
      updates.push({
        fieldKey: 'areas',
        fieldName: PROJECT_FIELD_NAMES.areas,
        fieldId: areasField.id,
        value: { text: desiredText },
        displayValue: desiredText,
      });
    }
  }

  return updates;
}
