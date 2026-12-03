import type {
  AgentName,
  ProposeType,
  TicketArea,
  TicketPriority,
  TicketSize,
  TicketType,
} from '../../vendor/backlog-core.d.mts';

export const PANEL_TICKET_TYPES: readonly TicketType[] = [
  'feature',
  'bug',
  'fix',
  'chore',
  'docs',
  'spike',
];

export const PANEL_PROPOSE_TYPES: readonly ProposeType[] = [
  'feature',
  'bug',
  'fix',
  'chore',
  'docs',
];

export const PANEL_TICKET_AREAS: readonly TicketArea[] = [
  'api',
  'panel',
  'portal',
  'packages',
  'e2e',
  'docs',
  'tools',
];

export const PANEL_AGENT_NAMES: readonly AgentName[] = [
  'agy',
  'sonnet',
  'haiku',
  'opus',
  'titular',
];

export const PANEL_TICKET_SIZES: readonly TicketSize[] = ['S', 'M', 'L', 'XL'];

export const PANEL_TICKET_PRIORITIES: readonly TicketPriority[] = ['alta', 'media', 'baja'];
