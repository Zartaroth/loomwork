import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BacklogError } from '../domain/errors.ts';

const execFileAsync = promisify(execFile);

const DEFAULT_REST_BASE_URL = 'https://api.github.com';
const DEFAULT_GRAPHQL_URL = 'https://api.github.com/graphql';
const API_VERSION = '2022-11-28';

export type FetchLike = typeof globalThis.fetch;

export interface GitHubHttpClientOptions {
  tokenProvider?: () => Promise<string>;
  fetchImpl?: FetchLike;
  restBaseUrl?: string;
  graphqlUrl?: string;
}

/**
 * Obtiene el token de GitHub mediante `gh auth token` sin persistirlo en disco ni exponerlo.
 */
export async function resolveGhAuthToken(): Promise<string> {
  try {
    const { stdout } = await execFileAsync('gh', ['auth', 'token'], {
      encoding: 'utf8',
    });
    const token = stdout.trim();
    if (token.length === 0) {
      throw new Error('token vacío');
    }
    return token;
  } catch {
    throw new BacklogError(
      'GITHUB_ERROR',
      'No se pudo obtener el token de GitHub con "gh auth token". Inicia sesión con "gh auth login" y asegúrate de tener el scope "project" (gh auth refresh -s project).',
    );
  }
}

function formatScopeHint(message: string): string {
  if (/scope|permission|insufficient|forbidden|resource not accessible/i.test(message)) {
    return `${message} (si falta el permiso de Projects, ejecuta: gh auth refresh -s project)`;
  }
  return message;
}

/**
 * Cliente HTTP ligero sobre `fetch` para la API REST y GraphQL de GitHub.
 */
export class GitHubHttpClient {
  private readonly tokenProvider: () => Promise<string>;
  private readonly fetchImpl: FetchLike;
  private readonly restBaseUrl: string;
  private readonly graphqlUrl: string;
  private cachedToken: string | null = null;

  constructor(options: GitHubHttpClientOptions = {}) {
    this.tokenProvider = options.tokenProvider ?? resolveGhAuthToken;
    // eslint-disable-next-line no-restricted-properties -- Adaptador HTTP de GitHub en Node (fuera de las SPA frontend)
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.restBaseUrl = options.restBaseUrl ?? DEFAULT_REST_BASE_URL;
    this.graphqlUrl = options.graphqlUrl ?? DEFAULT_GRAPHQL_URL;
  }

  private async getToken(): Promise<string> {
    if (this.cachedToken === null) {
      this.cachedToken = await this.tokenProvider();
    }
    return this.cachedToken;
  }

  async requestRest<T>(
    method: 'GET' | 'POST' | 'PATCH',
    pathname: string,
    body?: unknown,
    allow404 = false,
  ): Promise<T | null> {
    const token = await this.getToken();
    const response = await this.fetchImpl(`${this.restBaseUrl}${pathname}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': API_VERSION,
        'User-Agent': 'fivold-backlog',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (allow404 && response.status === 404) {
      return null;
    }

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const apiMessage =
        parsed && typeof parsed === 'object' && 'message' in parsed
          ? String((parsed as { message: unknown }).message)
          : `HTTP ${response.status}`;
      throw new BacklogError(
        'GITHUB_ERROR',
        `Error de GitHub REST (${method} ${pathname}): ${formatScopeHint(apiMessage)}`,
      );
    }

    return parsed as T;
  }

  async paginateRest<T>(pathname: string, extraQuery = ''): Promise<T[]> {
    const results: T[] = [];
    const separator = extraQuery.length > 0 ? `${extraQuery}&` : '';
    for (let page = 1; ; page += 1) {
      const batch = await this.requestRest<T[]>(
        'GET',
        `${pathname}?${separator}per_page=100&page=${page}`,
      );
      if (!batch || batch.length === 0) {
        break;
      }
      results.push(...batch);
      if (batch.length < 100) {
        break;
      }
    }
    return results;
  }

  async requestGraphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const token = await this.getToken();
    const response = await this.fetchImpl(this.graphqlUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'fivold-backlog',
      },
      body: JSON.stringify({ query, variables }),
    });

    const text = await response.text();
    let parsed: { data?: T; errors?: Array<{ message?: string; type?: string }> } | null = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text) as {
          data?: T;
          errors?: Array<{ message?: string; type?: string }>;
        };
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const detail = parsed?.errors?.[0]?.message ?? `HTTP ${response.status}`;
      throw new BacklogError('GITHUB_ERROR', `Error de GitHub GraphQL: ${formatScopeHint(detail)}`);
    }

    if (parsed?.errors && parsed.errors.length > 0) {
      const messages = parsed.errors.map((e) => e.message ?? e.type ?? 'Error GraphQL').join('; ');
      throw new BacklogError(
        'GITHUB_ERROR',
        `Error de GitHub GraphQL: ${formatScopeHint(messages)}`,
      );
    }

    if (!parsed?.data) {
      throw new BacklogError('GITHUB_ERROR', 'Respuesta vacía de GitHub GraphQL.');
    }

    return parsed.data;
  }
}
