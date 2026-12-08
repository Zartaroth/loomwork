import type {
  BacklogConfig,
  ProposeType,
  TicketPriority,
  TicketRole,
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

export const DEFAULT_PANEL_ROLES: readonly TicketRole[] = [
  'builder',
  'solver',
  'runner',
  'orchestrator',
  'owner',
];

export function getConfiguredPanelRoles(config: BacklogConfig | null | undefined): TicketRole[] {
  if (!config?.roster) {
    return [...DEFAULT_PANEL_ROLES];
  }
  const rosterKeys = Object.keys(config.roster).filter((key) => key !== 'orchestrator');
  const ordered = [...rosterKeys, 'orchestrator', 'owner'];
  return [...new Set(ordered)];
}

export const PANEL_TICKET_SIZES: readonly TicketSize[] = ['S', 'M', 'L', 'XL'];

export const PANEL_TICKET_PRIORITIES: readonly TicketPriority[] = ['alta', 'media', 'baja'];
