import type { Epic, EpicFrontmatter, EpicId, EpicStatus } from '@loomwork/core';
import { formatEpicOptionName, type DesiredIssueSnapshot } from '../mapping/index.ts';
import type { GitHubIssue } from '../port/index.ts';

export type DesiredEpicIssueSnapshot = DesiredIssueSnapshot;

export { formatEpicOptionName };

export function formatEpicIssueTitle(epic: EpicFrontmatter): string {
  return `[${epic.id}] ${epic.title}`;
}

export function formatEpicIssueBody(epic: Epic, owner: string, repo: string): string {
  const id = epic.frontmatter.id;
  const fileUrl = `https://github.com/${owner}/${repo}/blob/loomwork/epics/${id}.md`;
  const header = [
    `> **Read-only mirror of the epic (\`${id}\`).**`,
    `> This issue is edited only from [\`epics/${id}.md\`](${fileUrl}) on the \`loomwork\` branch.`,
    `> Any change made directly on GitHub will be overwritten on the next sync.`,
  ].join('\n');

  const parts = [header, '---'];
  if (epic.frontmatter.sdd) {
    parts.push(`SDD: \`${epic.frontmatter.sdd}\``);
  }
  const body = epic.body.replace(/\r\n/g, '\n').trim();
  if (body.length > 0) {
    parts.push(body);
  }
  return parts.join('\n\n');
}

export function getExpectedEpicIssueState(status: EpicStatus): {
  state: 'open' | 'closed';
  stateReason?: 'completed' | 'not_planned';
} {
  if (status === 'closed') {
    return { state: 'closed', stateReason: 'completed' };
  }
  if (status === 'discarded') {
    return { state: 'closed', stateReason: 'not_planned' };
  }
  return { state: 'open' };
}

export function buildDesiredEpicIssueSnapshot(
  epic: Epic,
  owner: string,
  repo: string,
  milestoneNumberByPhase: ReadonlyMap<number, number>,
): DesiredEpicIssueSnapshot {
  const fm = epic.frontmatter;
  const expectedState = getExpectedEpicIssueState(fm.status);
  const phase = fm.phase ?? null;
  return {
    title: formatEpicIssueTitle(fm),
    body: formatEpicIssueBody(epic, owner, repo),
    labels: ['type:epic'],
    milestoneNumber: phase !== null ? (milestoneNumberByPhase.get(phase) ?? null) : null,
    state: expectedState.state,
    ...(expectedState.stateReason ? { stateReason: expectedState.stateReason } : {}),
  };
}

const EPIC_TITLE_REGEX = /^\[(EPIC-\d{2,})\]/;

export function indexIssuesByEpicId(issues: readonly GitHubIssue[]): Map<EpicId, GitHubIssue> {
  const byEpicId = new Map<EpicId, GitHubIssue>();
  const ordered = [...issues].sort((a, b) => a.number - b.number);
  for (const issue of ordered) {
    const match = EPIC_TITLE_REGEX.exec(issue.title);
    if (match?.[1]) {
      const id = match[1] as EpicId;
      if (!byEpicId.has(id)) {
        byEpicId.set(id, issue);
      }
    }
  }
  return byEpicId;
}
