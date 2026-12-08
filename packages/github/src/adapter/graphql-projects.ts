import { BacklogError } from '@loomwork/core';
import {
  getProjectDetailsGql,
  mapGraphQlField,
  type RawGraphQlFieldNode,
} from './graphql-project-details.ts';
import type { GitHubHttpClient } from './http-client.ts';
import type {
  GitHubProjectField,
  GitHubProjectSummary,
  GitHubSingleSelectOptionInput,
} from '../port/index.ts';

export { getProjectDetailsGql };

export async function fetchRepositoryNodeId(
  client: GitHubHttpClient,
  owner: string,
  repo: string,
): Promise<string> {
  const data = await client.requestGraphql<{ repository: { id: string } | null }>(
    `query ($owner: String!, $repo: String!) {
      repository(owner: $owner, name: $repo) {
        id
      }
    }`,
    { owner, repo },
  );
  if (!data.repository) {
    throw new BacklogError('GITHUB_ERROR', `Repository ${owner}/${repo} not found.`);
  }
  return data.repository.id;
}

export async function findUserProjectByTitleGql(
  client: GitHubHttpClient,
  owner: string,
  title: string,
): Promise<GitHubProjectSummary | null> {
  let cursor: string | null = null;
  for (;;) {
    const data: {
      user: {
        projectsV2: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: Array<{
            id: string;
            number: number;
            title: string;
            repositories: { nodes: Array<{ id: string }> };
          } | null>;
        };
      } | null;
    } = await client.requestGraphql(
      `query ($owner: String!, $cursor: String) {
        user(login: $owner) {
          projectsV2(first: 50, after: $cursor) {
            pageInfo { hasNextPage endCursor }
            nodes {
              id
              number
              title
              repositories(first: 20) { nodes { id } }
            }
          }
        }
      }`,
      { owner, cursor },
    );

    if (!data.user) {
      throw new BacklogError('GITHUB_ERROR', `User "${owner}" not found on GitHub.`);
    }

    for (const node of data.user.projectsV2.nodes) {
      if (node && node.title === title) {
        return {
          id: node.id,
          number: node.number,
          title: node.title,
          linkedRepoIds: node.repositories.nodes.map((r) => r.id),
        };
      }
    }

    if (!data.user.projectsV2.pageInfo.hasNextPage) {
      return null;
    }
    cursor = data.user.projectsV2.pageInfo.endCursor;
  }
}

export async function createUserProjectGql(
  client: GitHubHttpClient,
  owner: string,
  title: string,
  repositoryId: string,
): Promise<GitHubProjectSummary> {
  const ownerData = await client.requestGraphql<{ user: { id: string } | null }>(
    `query ($owner: String!) { user(login: $owner) { id } }`,
    { owner },
  );
  if (!ownerData.user) {
    throw new BacklogError('GITHUB_ERROR', `User "${owner}" not found on GitHub.`);
  }

  const created = await client.requestGraphql<{
    createProjectV2: {
      projectV2: {
        id: string;
        number: number;
        title: string;
        repositories: { nodes: Array<{ id: string }> };
      };
    };
  }>(
    `mutation ($ownerId: ID!, $title: String!, $repositoryId: ID!) {
      createProjectV2(input: { ownerId: $ownerId, title: $title, repositoryId: $repositoryId }) {
        projectV2 {
          id
          number
          title
          repositories(first: 20) { nodes { id } }
        }
      }
    }`,
    { ownerId: ownerData.user.id, title, repositoryId },
  );

  const project = created.createProjectV2.projectV2;
  return {
    id: project.id,
    number: project.number,
    title: project.title,
    linkedRepoIds: project.repositories.nodes.map((r) => r.id),
  };
}

export async function linkProjectToRepositoryGql(
  client: GitHubHttpClient,
  projectId: string,
  repositoryId: string,
): Promise<void> {
  await client.requestGraphql(
    `mutation ($projectId: ID!, $repositoryId: ID!) {
      linkProjectV2ToRepository(input: { projectId: $projectId, repositoryId: $repositoryId }) {
        repository { id }
      }
    }`,
    { projectId, repositoryId },
  );
}

export async function createProjectFieldGql(
  client: GitHubHttpClient,
  input: {
    projectId: string;
    name: string;
    dataType: 'SINGLE_SELECT' | 'TEXT';
    options?: readonly GitHubSingleSelectOptionInput[];
  },
): Promise<GitHubProjectField> {
  const res = await client.requestGraphql<{
    createProjectV2Field: { projectV2Field: RawGraphQlFieldNode };
  }>(
    `mutation ($input: CreateProjectV2FieldInput!) {
      createProjectV2Field(input: $input) {
        projectV2Field {
          ... on ProjectV2Field { id name dataType }
          ... on ProjectV2SingleSelectField {
            id
            name
            dataType
            options { id name color description }
          }
        }
      }
    }`,
    {
      input: {
        projectId: input.projectId,
        name: input.name,
        dataType: input.dataType,
        ...(input.dataType === 'SINGLE_SELECT'
          ? {
              singleSelectOptions: (input.options ?? []).map((opt) => ({
                name: opt.name,
                color: opt.color,
                description: opt.description,
              })),
            }
          : {}),
      },
    },
  );

  const mapped = mapGraphQlField(res.createProjectV2Field.projectV2Field);
  if (!mapped) {
    throw new BacklogError('GITHUB_ERROR', `Could not create field "${input.name}".`);
  }
  return mapped;
}

export async function updateProjectFieldGql(
  client: GitHubHttpClient,
  input: {
    fieldId: string;
    name: string;
    options?: readonly GitHubSingleSelectOptionInput[];
  },
): Promise<GitHubProjectField> {
  const res = await client.requestGraphql<{
    updateProjectV2Field: { projectV2Field: RawGraphQlFieldNode };
  }>(
    `mutation ($input: UpdateProjectV2FieldInput!) {
      updateProjectV2Field(input: $input) {
        projectV2Field {
          ... on ProjectV2Field { id name dataType }
          ... on ProjectV2SingleSelectField {
            id
            name
            dataType
            options { id name color description }
          }
        }
      }
    }`,
    {
      input: {
        fieldId: input.fieldId,
        name: input.name,
        ...(input.options !== undefined
          ? {
              singleSelectOptions: input.options.map((opt) => ({
                ...(opt.id ? { id: opt.id } : {}),
                name: opt.name,
                color: opt.color,
                description: opt.description,
              })),
            }
          : {}),
      },
    },
  );

  const mapped = mapGraphQlField(res.updateProjectV2Field.projectV2Field);
  if (!mapped) {
    throw new BacklogError('GITHUB_ERROR', `Could not update field "${input.name}".`);
  }
  return mapped;
}

export async function addIssueToProjectGql(
  client: GitHubHttpClient,
  projectId: string,
  issueNodeId: string,
): Promise<string> {
  const res = await client.requestGraphql<{
    addProjectV2ItemById: { item: { id: string } };
  }>(
    `mutation ($projectId: ID!, $contentId: ID!) {
      addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
        item { id }
      }
    }`,
    { projectId, contentId: issueNodeId },
  );
  return res.addProjectV2ItemById.item.id;
}

export async function updateProjectItemFieldValueGql(
  client: GitHubHttpClient,
  input: {
    projectId: string;
    itemId: string;
    fieldId: string;
    value: { singleSelectOptionId: string } | { text: string };
  },
): Promise<void> {
  await client.requestGraphql(
    `mutation ($projectId: ID!, $itemId: ID!, $fieldId: ID!, $value: ProjectV2FieldValue!) {
      updateProjectV2ItemFieldValue(
        input: { projectId: $projectId, itemId: $itemId, fieldId: $fieldId, value: $value }
      ) {
        projectV2Item { id }
      }
    }`,
    input,
  );
}
