import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseBacklogConfig,
  parseLegacyBacklogConfig,
  serializeBacklogConfig,
  serializeTicket,
  type SerializableTicket,
} from '../../domain/codec.ts';
import type { TicketFrontmatter } from '../../domain/types.ts';
import { allocateNextTicketId } from '../../infra/id-allocator.ts';
import { LOOMWORK_CONFIG_FILE } from '../../infra/storage-constants.ts';
import { convertLegacyConfigToLoomwork } from '../../migrations/0001-backlog-to-loomwork.ts';
import {
  migrateV1ConfigToV2,
  migrateV1TicketContent,
} from '../../migrations/0002-english-states.ts';
import { migrateV2ConfigToV3, migrateV2TicketToV3 } from '../../migrations/0003-ticket-sections.ts';
import { migrateV3ConfigToV4, migrateV3TicketToV4 } from '../../migrations/0004-generic-roles.ts';
import { runBacklogCheck } from '../check.ts';
import { buildBacklogConfig, deriveTicketPrefix } from '../init-config.ts';

const FIXTURE_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures/fivold-backlog',
);
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeBacklog(
  config: ReturnType<typeof buildBacklogConfig>,
  tickets: SerializableTicket[],
  nextId: number,
): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-unhardcode-'));
  tempDirs.push(dir);
  await fs.mkdir(path.join(dir, 'tickets'), { recursive: true });
  await fs.writeFile(path.join(dir, LOOMWORK_CONFIG_FILE), serializeBacklogConfig(config), 'utf8');
  await fs.writeFile(path.join(dir, 'next-id'), `${nextId}\n`, 'utf8');
  for (const t of tickets) {
    await fs.writeFile(
      path.join(dir, 'tickets', `${t.frontmatter.id}.md`),
      serializeTicket(t),
      'utf8',
    );
  }
  return dir;
}

function ticket(id: string, overrides: Partial<TicketFrontmatter> = {}): SerializableTicket {
  const at = '2026-12-03T10:00:00.000Z';
  return {
    frontmatter: {
      id: id as TicketFrontmatter['id'],
      title: `Ticket ${id}`,
      type: 'feature',
      phase: 0,
      area: ['core'],
      role: 'builder',
      size: 'M',
      priority: 'media',
      status: 'backlog',
      deps: [],
      parent: null,
      assignee: null,
      branch: null,
      pr: null,
      github: null,
      created: { at, by: 'orchestrator' },
      history: [{ at, by: 'orchestrator', action: 'create', to: 'backlog' }],
      ...overrides,
    },
    body: '',
  };
}

describe('A backlog with another prefix, areas and phases validates', () => {
  const config = buildBacklogConfig({
    name: 'loomwork',
    prefix: 'LW',
    areas: ['core', 'github', 'board-ui'],
  });

  it('accepts LW-NNNN tickets with their own areas', async () => {
    const dir = await makeBacklog(
      config,
      [ticket('LW-0001'), ticket('LW-0002', { area: ['github', 'board-ui'], deps: ['LW-0001'] })],
      3,
    );
    const res = await runBacklogCheck(dir);
    expect(res.issues).toEqual([]);
    expect(res.ok).toBe(true);
  });

  it('rejects ids of another prefix, naming the configured prefix', async () => {
    const dir = await makeBacklog(config, [ticket('FIV-0001')], 2);
    const res = await runBacklogCheck(dir);
    expect(res.ok).toBe(false);
    const msg = res.issues.map((i) => i.message).join('\n');
    expect(msg).toContain('LW');
    expect(msg).toContain('FIV-0001');
  });

  it("rejects areas that are not in the backlog's own fields.areas", async () => {
    const dir = await makeBacklog(config, [ticket('LW-0001', { area: ['api'] })], 2);
    const res = await runBacklogCheck(dir);
    expect(res.ok).toBe(false);
    expect(res.issues.map((i) => i.message).join('\n')).toMatch(/api/);
  });

  it('rejects phases that do not exist in the configuration', async () => {
    const dir = await makeBacklog(config, [ticket('LW-0001', { phase: 3 })], 2);
    const res = await runBacklogCheck(dir);
    expect(res.ok).toBe(false);
    expect(res.issues.map((i) => i.message).join('\n')).toMatch(/phase/i);
  });

  it('accepts phases with any number declared in the configuration', async () => {
    const custom = buildBacklogConfig({
      name: 'x',
      prefix: 'XY',
      areas: ['core'],
      phases: [
        { id: 0, name: 'Cero', description: 'a' },
        { id: 7, name: 'Siete', description: 'b' },
      ],
    });
    const dir = await makeBacklog(custom, [ticket('XY-0001', { phase: 7 })], 2);
    expect((await runBacklogCheck(dir)).issues).toEqual([]);
  });
});

describe('Configuration validation', () => {
  it('rejects prefixes outside ^[A-Z][A-Z0-9]{1,9}$', () => {
    for (const prefix of ['fiv', 'F', '1AB', 'ABCDEFGHIJK', 'A-B']) {
      const raw = serializeBacklogConfig({
        ...buildBacklogConfig({ name: 'x', prefix: 'OK', areas: ['core'] }),
        project: { name: 'x', ticketPrefix: prefix, language: 'en' },
      });
      expect(() => parseBacklogConfig(raw), prefix).toThrowError(/ticketPrefix|prefijo/i);
    }
  });

  it('rejects empty areas or areas that are not lowercase kebab-case', () => {
    const base = buildBacklogConfig({ name: 'x', prefix: 'OK', areas: ['core'] });
    for (const areas of [[], ['Core'], ['my_area'], ['two words'], ['-x']]) {
      const raw = serializeBacklogConfig({ ...base, fields: { ...base.fields, areas } });
      expect(() => parseBacklogConfig(raw), JSON.stringify(areas)).toThrowError();
    }
  });
});

describe('Identifier allocator', () => {
  it('uses the given prefix and pads to at least 4 digits', async () => {
    const dir = await makeBacklog(
      buildBacklogConfig({ name: 'x', prefix: 'LW', areas: ['core'] }),
      [],
      1,
    );
    expect(await allocateNextTicketId(dir, 'LW')).toBe('LW-0001');
    expect(await allocateNextTicketId(dir, 'LW')).toBe('LW-0002');
  });
});

describe('Real Fivold backlog (fixture)', () => {
  it('keeps validating after converting backlog.yaml to loomwork.yaml and migrating states, sections and roles to v4', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-fivold-'));
    tempDirs.push(dir);
    await fs.cp(FIXTURE_DIR, dir, { recursive: true });
    const legacy = parseLegacyBacklogConfig(
      await fs.readFile(path.join(dir, 'backlog.yaml'), 'utf8'),
    );
    const v1Config = convertLegacyConfigToLoomwork(legacy, 'es');
    const v2Config = migrateV1ConfigToV2(v1Config, 'es');
    const v3Config = migrateV2ConfigToV3(v2Config);
    await fs.writeFile(
      path.join(dir, LOOMWORK_CONFIG_FILE),
      serializeBacklogConfig(migrateV3ConfigToV4(v3Config)),
      'utf8',
    );
    const ticketsDir = path.join(dir, 'tickets');
    for (const fileName of await fs.readdir(ticketsDir)) {
      if (!fileName.endsWith('.md')) continue;
      const absPath = path.join(ticketsDir, fileName);
      const raw = await fs.readFile(absPath, 'utf8');
      const v2Raw = migrateV1TicketContent(raw, `tickets/${fileName}`);
      const { nextContent: v3Raw } = migrateV2TicketToV3(v2Raw, `tickets/${fileName}`);
      const v4Raw = migrateV3TicketToV4(v3Raw, `tickets/${fileName}`);
      await fs.writeFile(absPath, v4Raw, 'utf8');
    }
    const res = await runBacklogCheck(dir);
    expect(res.issues).toEqual([]);
    expect(res.ticketCount).toBeGreaterThan(0);
  });
});

describe('Neutral init defaults', () => {
  it('derives the prefix from the name', () => {
    expect(deriveTicketPrefix('loomwork')).toBe('LW');
    expect(deriveTicketPrefix('fivold-platform')).toBe('FP');
    expect(deriveTicketPrefix('My Cool App')).toBe('MCA');
    expect(deriveTicketPrefix('api')).toMatch(/^[A-Z][A-Z0-9]{1,9}$/);
    expect(deriveTicketPrefix('123')).toMatch(/^[A-Z][A-Z0-9]{1,9}$/);
  });

  it('without options writes the name, derived prefix, areas core/docs/repo and one phase 0 · Backlog', () => {
    const config = buildBacklogConfig({ name: 'loomwork' });
    expect(config.project).toEqual({ name: 'loomwork', ticketPrefix: 'LW', language: 'en' });
    expect(config.fields.areas).toEqual(['core', 'docs', 'repo']);
    expect(config.phases).toHaveLength(1);
    expect(config.phases[0]).toMatchObject({ id: 0, name: 'Backlog' });
  });

  it('options replace the defaults', () => {
    const config = buildBacklogConfig({
      name: 'loomwork',
      prefix: 'LOOM',
      areas: ['a', 'b-c'],
      phases: [{ id: 2, name: 'Dos', description: 'd' }],
    });
    expect(config.project.ticketPrefix).toBe('LOOM');
    expect(config.fields.areas).toEqual(['a', 'b-c']);
    expect(config.phases).toEqual([{ id: 2, name: 'Dos', description: 'd' }]);
  });

  it('rejects an invalid prefix or areas', () => {
    expect(() => buildBacklogConfig({ name: 'x', prefix: 'lw' })).toThrowError(/prefix/i);
    expect(() => buildBacklogConfig({ name: 'x', areas: [] })).toThrowError();
    expect(() => buildBacklogConfig({ name: 'x', areas: ['Bad_Area'] })).toThrowError();
  });
});
