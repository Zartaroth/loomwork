import {
  TICKET_SECTION_NAMES,
  normalizeContent,
  updateFenceState,
  type TicketSectionName,
} from '../shared/index.ts';
import type { TicketSections } from './types.ts';

export const SECTION_HEADINGS: Readonly<Record<TicketSectionName, string>> = {
  spec: '## Spec',
  plan: '## Plan',
  log: '## Log',
  report: '## Report',
};

const HEADING_TO_SECTION: Readonly<Record<string, TicketSectionName>> = {
  '## Spec': 'spec',
  '## Plan': 'plan',
  '## Log': 'log',
  '## Report': 'report',
};

export interface SectionInspection {
  sections: TicketSections;
  presentHeadings: TicketSectionName[];
  missingHeadings: TicketSectionName[];
  duplicateHeadings: TicketSectionName[];
  outOfOrder: boolean;
  hasAllCanonicalHeadings: boolean;
}

/**
 * Inspects the Markdown body of a ticket and extracts its four canonical sections.
 * Any text before the first canonical heading belongs to `spec`.
 */
export function inspectTicketSections(rawBody: string): SectionInspection {
  const normalized = rawBody.replace(/\r\n/g, '\n');
  const lines = normalized.length > 0 ? normalized.split('\n') : [];

  const preambleLines: string[] = [];
  const buffers: Record<TicketSectionName, string[]> = {
    spec: [],
    plan: [],
    log: [],
    report: [],
  };

  let activeSection: TicketSectionName | null = null;
  let fence: { char: '`' | '~'; length: number } | null = null;
  const presentHeadings: TicketSectionName[] = [];
  const seen = new Set<TicketSectionName>();
  const duplicateSet = new Set<TicketSectionName>();

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = updateFenceState(trimmed, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      if (activeSection) {
        buffers[activeSection].push(line);
      } else {
        preambleLines.push(line);
      }
      continue;
    }

    if (!fence) {
      const headingSection = HEADING_TO_SECTION[trimmed];
      if (headingSection) {
        if (seen.has(headingSection)) {
          duplicateSet.add(headingSection);
        } else {
          seen.add(headingSection);
        }
        presentHeadings.push(headingSection);
        activeSection = headingSection;
        continue;
      }
    }

    if (activeSection) {
      buffers[activeSection].push(line);
    } else {
      preambleLines.push(line);
    }
  }

  const preambleText = normalizeContent(preambleLines.join('\n'));
  const explicitSpec = normalizeContent(buffers.spec.join('\n'));
  const spec =
    preambleText && explicitSpec
      ? `${preambleText}\n\n${explicitSpec}`
      : preambleText || explicitSpec;

  const sections: TicketSections = {
    spec,
    plan: normalizeContent(buffers.plan.join('\n')),
    log: normalizeContent(buffers.log.join('\n')),
    report: normalizeContent(buffers.report.join('\n')),
  };

  const missingHeadings = TICKET_SECTION_NAMES.filter((name) => !seen.has(name));
  const duplicateHeadings = TICKET_SECTION_NAMES.filter((name) => duplicateSet.has(name));

  let lastOrderIdx = -1;
  let outOfOrder = false;
  for (const heading of presentHeadings) {
    const orderIdx = TICKET_SECTION_NAMES.indexOf(heading);
    if (orderIdx < lastOrderIdx) {
      outOfOrder = true;
      break;
    }
    lastOrderIdx = orderIdx;
  }

  return {
    sections,
    presentHeadings,
    missingHeadings,
    duplicateHeadings,
    outOfOrder,
    hasAllCanonicalHeadings:
      missingHeadings.length === 0 && duplicateHeadings.length === 0 && !outOfOrder,
  };
}

/**
 * Parses the Markdown body of a ticket into its four sections (`spec`, `plan`, `log`, `report`).
 */
export function parseTicketSections(rawBody: string): TicketSections {
  return inspectTicketSections(rawBody).sections;
}

/**
 * Serializes the four sections in the canonical order `## Spec`, `## Plan`, `## Log`, `## Report`.
 */
export function serializeTicketSections(sections: TicketSections): string {
  const blocks = TICKET_SECTION_NAMES.map((name) => {
    const heading = SECTION_HEADINGS[name];
    const content = normalizeContent(sections[name]);
    return content.length > 0 ? `${heading}\n\n${content}` : heading;
  });
  return `${blocks.join('\n\n')}\n`;
}

/**
 * If the content passed for a section starts with its own canonical heading (`## Spec`, etc.)
 * and does not introduce other canonical sections, removes that redundant heading.
 */
export function unwrapLeadingSectionHeading(content: string, section: TicketSectionName): string {
  const normalized = normalizeContent(content);
  if (!normalized) {
    return '';
  }
  const lines = normalized.split('\n');
  if (lines[0]?.trim() !== SECTION_HEADINGS[section]) {
    return normalized;
  }
  const rest = lines.slice(1).join('\n');
  const inspection = inspectTicketSections(rest);
  if (inspection.presentHeadings.length === 0) {
    return normalizeContent(rest);
  }
  return normalized;
}
