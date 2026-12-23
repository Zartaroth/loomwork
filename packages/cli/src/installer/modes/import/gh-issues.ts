import type { DetectEnv } from '../../detect/index.ts';

export interface GhIssue {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly url: string;
}

export type GhIssuesResult =
  | { readonly ok: true; readonly issues: readonly GhIssue[]; readonly pullRequests: number }
  | { readonly ok: false; readonly error: string };

const ISSUE_LIMIT = '200';

function toIssue(raw: unknown): { issue: GhIssue; isPullRequest: boolean } | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const item = raw as Record<string, unknown>;
  if (typeof item.number !== 'number' || !Number.isInteger(item.number) || item.number <= 0) {
    return null;
  }
  const url = typeof item.url === 'string' ? item.url : '';
  const labels = Array.isArray(item.labels)
    ? item.labels.flatMap((label: unknown) =>
        typeof label === 'object' &&
        label !== null &&
        typeof (label as { name?: unknown }).name === 'string'
          ? [(label as { name: string }).name]
          : [],
      )
    : [];
  return {
    issue: {
      number: item.number,
      title: typeof item.title === 'string' ? item.title : '',
      body: typeof item.body === 'string' ? item.body : '',
      labels,
      url,
    },
    isPullRequest:
      url.includes('/pull/') || item.pull_request !== undefined || item.isPullRequest === true,
  };
}

/** Reads open issues through the injected runner, the only way the installer talks to GitHub. */
export async function listOpenIssues(env: DetectEnv): Promise<GhIssuesResult> {
  const result = await env.run('gh', [
    'issue',
    'list',
    '--state',
    'open',
    '--limit',
    ISSUE_LIMIT,
    '--json',
    'number,title,body,labels,url',
  ]);
  if (result.code !== 0) {
    return { ok: false, error: result.stderr.trim() || `gh exited with code ${result.code}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout === '' ? '[]' : result.stdout);
  } catch {
    return { ok: false, error: 'gh printed something that is not JSON' };
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, error: 'gh did not print a list of issues' };
  }
  const items = parsed.flatMap((raw) => toIssue(raw) ?? []);
  return {
    ok: true,
    issues: items.filter((item) => !item.isPullRequest).map((item) => item.issue),
    pullRequests: items.filter((item) => item.isPullRequest).length,
  };
}
