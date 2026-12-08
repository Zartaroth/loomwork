import { describe, expect, it } from 'vitest';
import { FetchGitHubAdapter } from '../github-adapter.ts';

describe('FetchGitHubAdapter', () => {
  it('sends Bearer headers without exposing the token in errors and filters PRs in listIssues', async () => {
    const secretToken = 'gho_super_secret_token_do_not_leak';
    const requests: Array<{ url: string; auth: string | null }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      requests.push({ url, auth: headers.get('Authorization') });

      if (url.includes('/issues?')) {
        return new Response(
          JSON.stringify([
            {
              number: 10,
              node_id: 'I_10',
              title: '[FIV-0001] Issue real',
              body: 'Spec',
              state: 'open',
              state_reason: null,
              labels: [{ name: 'tipo:feature' }],
              milestone: null,
            },
            {
              number: 11,
              node_id: 'PR_11',
              title: 'Un PR',
              body: '',
              state: 'open',
              labels: [],
              milestone: null,
              pull_request: { url: 'https://api.github.com/...' },
            },
          ]),
          { status: 200 },
        );
      }

      if (url.endsWith('/graphql')) {
        return new Response(
          JSON.stringify({
            errors: [{ type: 'INSUFFICIENT_SCOPES', message: 'missing scope project' }],
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    };

    const adapter = new FetchGitHubAdapter({
      tokenProvider: async () => secretToken,
      fetchImpl: mockFetch,
    });

    const issues = await adapter.listIssues('Zartaroth', 'fivold-platform');
    expect(issues).toHaveLength(1);
    expect(issues[0]?.number).toBe(10);
    expect(requests[0]?.auth).toBe(`Bearer ${secretToken}`);

    expect(await adapter.getPullRequest('Zartaroth', 'fivold-platform', 999)).toBeNull();

    let caughtMessage = '';
    try {
      await adapter.getRepositoryNodeId('Zartaroth', 'fivold-platform');
    } catch (error) {
      caughtMessage = error instanceof Error ? error.message : String(error);
    }
    expect(caughtMessage).toContain('gh auth refresh -s project');
    expect(caughtMessage).not.toContain(secretToken);
  });
});
