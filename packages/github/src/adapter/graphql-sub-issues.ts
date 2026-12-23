import type { GitHubSubIssueRef } from '../port/index.ts';
import type { GitHubHttpClient } from './http-client.ts';

export async function listSubIssuesGql(
  client: GitHubHttpClient,
  owner: string,
  repo: string,
  parentIssueNumber: number,
): Promise<GitHubSubIssueRef[]> {
  const results: GitHubSubIssueRef[] = [];
  let cursor: string | null = null;

  for (;;) {
    const data: {
      repository: {
        issue: {
          subIssues: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: Array<{ id: string; number: number } | null>;
          };
        } | null;
      } | null;
    } = await client.requestGraphql(
      `query ($owner: String!, $repo: String!, $number: Int!, $cursor: String) {
        repository(owner: $owner, name: $repo) {
          issue(number: $number) {
            subIssues(first: 100, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes { id number }
            }
          }
        }
      }`,
      { owner, repo, number: parentIssueNumber, cursor },
    );

    const subIssues = data.repository?.issue?.subIssues;
    if (!subIssues) {
      break;
    }
    for (const node of subIssues.nodes) {
      if (node) {
        results.push({ number: node.number, nodeId: node.id });
      }
    }
    if (!subIssues.pageInfo.hasNextPage) {
      break;
    }
    cursor = subIssues.pageInfo.endCursor;
  }

  return results;
}

export async function addSubIssueGql(
  client: GitHubHttpClient,
  parentIssueNodeId: string,
  subIssueNodeId: string,
  replaceParent = true,
): Promise<void> {
  await client.requestGraphql(
    `mutation ($input: AddSubIssueInput!) {
      addSubIssue(input: $input) {
        issue { id }
        subIssue { id }
      }
    }`,
    {
      input: {
        issueId: parentIssueNodeId,
        subIssueId: subIssueNodeId,
        replaceParent,
      },
    },
  );
}

export async function removeSubIssueGql(
  client: GitHubHttpClient,
  parentIssueNodeId: string,
  subIssueNodeId: string,
): Promise<void> {
  await client.requestGraphql(
    `mutation ($input: RemoveSubIssueInput!) {
      removeSubIssue(input: $input) {
        issue { id }
      }
    }`,
    {
      input: {
        issueId: parentIssueNodeId,
        subIssueId: subIssueNodeId,
      },
    },
  );
}
