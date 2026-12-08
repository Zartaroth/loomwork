import { parsePlanTasks } from '@loomwork/core';
import type {
  BacklogConfig,
  BacklogService,
  Ticket,
  TicketFrontmatter,
  TicketStatus,
} from '@loomwork/core';
import type { GitHubIssue, GitHubIssueUpdateInput } from '../port/index.ts';
import { buildTicketLabels } from './field-specs.ts';

export async function resolveGitHubTarget(
  service: BacklogService,
  config: BacklogConfig,
  explicitOwner?: string,
  explicitRepo?: string,
): Promise<{ owner: string; repo: string }> {
  let owner: string | null | undefined = explicitOwner ?? config.github.owner;
  let repo: string | null | undefined = explicitRepo ?? config.github.repo;

  if (!owner || !repo) {
    const originUrl = await service.getOriginUrl();
    const parsed = originUrl ? parseGitHubRemoteUrl(originUrl) : null;
    owner = owner ?? parsed?.owner;
    repo = repo ?? parsed?.repo;
  }

  if (!owner || !repo) {
    throw new Error(
      'Could not determine the GitHub owner/repo: configure the origin remote or pass --owner and --repo.',
    );
  }

  return { owner, repo };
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
