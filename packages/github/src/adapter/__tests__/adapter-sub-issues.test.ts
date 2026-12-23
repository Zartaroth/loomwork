import { describe, expect, it } from 'vitest';
import { FetchGitHubAdapter } from '../index.ts';

describe('FetchGitHubAdapter label rename, field update, and sub-issues', () => {
  it('sends new_name when renaming labels, updateProjectV2Field for TEXT/SINGLE_SELECT, and GraphQL sub-issue queries/mutations', async () => {
    const calls: Array<{ method: string; url: string; body: unknown }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });

      if (method === 'PATCH' && url.includes('/labels/tipo%3Afeature')) {
        return new Response(
          JSON.stringify({
            name: 'type:feature',
            color: '0e8a16',
            description: 'Ticket type: feature',
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/graphql')) {
        const query = String((body as { query: string }).query);
        if (query.includes('updateProjectV2Field')) {
          return new Response(
            JSON.stringify({
              data: {
                updateProjectV2Field: {
                  projectV2Field: { id: 'PVTF_1', name: 'Areas', dataType: 'TEXT' },
                },
              },
            }),
            { status: 200 },
          );
        }
        if (query.includes('subIssues')) {
          return new Response(
            JSON.stringify({
              data: {
                repository: {
                  issue: {
                    subIssues: {
                      pageInfo: { hasNextPage: false, endCursor: null },
                      nodes: [{ id: 'I_child_1', number: 10 }],
                    },
                  },
                },
              },
            }),
            { status: 200 },
          );
        }
        if (query.includes('addSubIssue')) {
          return new Response(
            JSON.stringify({
              data: { addSubIssue: { issue: { id: 'I_parent' }, subIssue: { id: 'I_child_1' } } },
            }),
            { status: 200 },
          );
        }
        if (query.includes('removeSubIssue')) {
          return new Response(
            JSON.stringify({ data: { removeSubIssue: { issue: { id: 'I_parent' } } } }),
            { status: 200 },
          );
        }
      }

      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    };

    const adapter = new FetchGitHubAdapter({
      tokenProvider: async () => 'gho_test_token',
      fetchImpl: mockFetch,
    });

    const renamed = await adapter.updateLabel(
      'Zartaroth',
      'loomwork',
      { name: 'type:feature', color: '0e8a16', description: 'Ticket type: feature' },
      'tipo:feature',
    );
    expect(renamed.name).toBe('type:feature');
    expect(calls[0]?.body).toEqual({
      new_name: 'type:feature',
      color: '0e8a16',
      description: 'Ticket type: feature',
    });

    const field = await adapter.updateProjectField({ fieldId: 'PVTF_1', name: 'Areas' });
    expect(field).toEqual({ id: 'PVTF_1', name: 'Areas', dataType: 'TEXT' });

    const subs = await adapter.listSubIssues('Zartaroth', 'loomwork', 1);
    expect(subs).toEqual([{ number: 10, nodeId: 'I_child_1' }]);

    await adapter.addSubIssue('Zartaroth', 'loomwork', 'I_parent', 'I_child_1', {
      replaceParent: true,
    });
    await adapter.removeSubIssue('Zartaroth', 'loomwork', 'I_parent', 'I_child_1');
    expect(calls).toHaveLength(5);
  });
});
