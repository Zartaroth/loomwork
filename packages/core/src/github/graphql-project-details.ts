import { BacklogError } from '../domain/errors.ts';
import type { GitHubHttpClient } from './http-client.ts';
import type {
  GitHubProjectDetails,
  GitHubProjectField,
  GitHubProjectItem,
  GitHubProjectItemFieldValue,
  GitHubSingleSelectOption,
  ProjectOptionColor,
} from './port.ts';

export interface RawGraphQlFieldNode {
  id?: string;
  name?: string;
  dataType?: string;
  options?: Array<{
    id: string;
    name: string;
    color?: string;
    description?: string | null;
  }>;
}

function normalizeColor(raw: string | undefined): ProjectOptionColor {
  const valid: ProjectOptionColor[] = [
    'GRAY',
    'BLUE',
    'GREEN',
    'YELLOW',
    'ORANGE',
    'RED',
    'PINK',
    'PURPLE',
  ];
  return raw && valid.includes(raw as ProjectOptionColor) ? (raw as ProjectOptionColor) : 'GRAY';
}

export function mapGraphQlField(node: RawGraphQlFieldNode): GitHubProjectField | null {
  if (!node.id || !node.name) {
    return null;
  }
  if (node.dataType === 'SINGLE_SELECT') {
    const options: GitHubSingleSelectOption[] = (node.options ?? []).map((opt) => ({
      id: opt.id,
      name: opt.name,
      color: normalizeColor(opt.color),
      description: opt.description ?? '',
    }));
    return {
      id: node.id,
      name: node.name,
      dataType: 'SINGLE_SELECT',
      options,
    };
  }
  if (node.dataType === 'TEXT') {
    return {
      id: node.id,
      name: node.name,
      dataType: 'TEXT',
    };
  }
  return null;
}

export async function getProjectDetailsGql(
  client: GitHubHttpClient,
  projectId: string,
): Promise<GitHubProjectDetails> {
  const meta = await client.requestGraphql<{
    node: {
      id: string;
      number: number;
      title: string;
      fields: { nodes: RawGraphQlFieldNode[] };
    } | null;
  }>(
    `query ($projectId: ID!) {
      node(id: $projectId) {
        ... on ProjectV2 {
          id
          number
          title
          fields(first: 50) {
            nodes {
              ... on ProjectV2Field { id name dataType }
              ... on ProjectV2SingleSelectField {
                id
                name
                dataType
                options { id name color description }
              }
            }
          }
        }
      }
    }`,
    { projectId },
  );

  if (!meta.node) {
    throw new BacklogError(
      'GITHUB_ERROR',
      `No se encontró el Project v2 (${projectId}) en GitHub.`,
    );
  }

  const fields = meta.node.fields.nodes
    .map(mapGraphQlField)
    .filter((f): f is GitHubProjectField => f !== null);

  const items: GitHubProjectItem[] = [];
  let cursor: string | null = null;
  for (;;) {
    const pageData: {
      node: {
        items: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: Array<{
            id: string;
            content: { id?: string; number?: number } | null;
            fieldValues: {
              nodes: Array<{
                field?: { id?: string; name?: string } | null;
                optionId?: string | null;
                name?: string | null;
                text?: string | null;
              }>;
            };
          } | null>;
        };
      } | null;
    } = await client.requestGraphql(
      `query ($projectId: ID!, $cursor: String) {
        node(id: $projectId) {
          ... on ProjectV2 {
            items(first: 100, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes {
                id
                content { ... on Issue { id number } }
                fieldValues(first: 20) {
                  nodes {
                    ... on ProjectV2ItemFieldSingleSelectValue {
                      field { ... on ProjectV2SingleSelectField { id name } }
                      optionId
                      name
                    }
                    ... on ProjectV2ItemFieldTextValue {
                      field { ... on ProjectV2Field { id name } }
                      text
                    }
                  }
                }
              }
            }
          }
        }
      }`,
      { projectId, cursor },
    );

    const pageItems = pageData.node?.items;
    if (!pageItems) {
      break;
    }

    for (const item of pageItems.nodes) {
      if (!item) {
        continue;
      }
      const fieldValues: GitHubProjectItemFieldValue[] = [];
      for (const fv of item.fieldValues.nodes) {
        const fieldId = fv.field?.id;
        const fieldName = fv.field?.name;
        if (!fieldId || !fieldName) {
          continue;
        }
        if ('optionId' in fv) {
          fieldValues.push({
            fieldId,
            fieldName,
            kind: 'single_select',
            optionId: fv.optionId ?? null,
            name: fv.name ?? null,
          });
        } else if ('text' in fv) {
          fieldValues.push({
            fieldId,
            fieldName,
            kind: 'text',
            text: fv.text ?? null,
          });
        }
      }

      items.push({
        id: item.id,
        issueNumber: item.content?.number ?? null,
        issueNodeId: item.content?.id ?? null,
        fieldValues,
      });
    }

    if (!pageItems.pageInfo.hasNextPage) {
      break;
    }
    cursor = pageItems.pageInfo.endCursor;
  }

  return {
    id: meta.node.id,
    number: meta.node.number,
    title: meta.node.title,
    fields,
    items,
  };
}
