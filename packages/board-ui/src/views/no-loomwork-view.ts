import type { SupportedStatusLanguage } from '@loomwork/core';
import type { BacklogSnapshot } from '../protocol/index.ts';
import { getPanelStrings } from '../i18n/index.ts';
import { escapeHtmlText } from './icons.ts';

export const INIT_COMMAND = 'npx loomwork init';

/**
 * The screen of an active project that does not use Loomwork: its name, how to set it up and the
 * boards of the other open projects. It renders no control that writes.
 */
export function renderNoLoomworkHtml(
  snapshot: BacklogSnapshot,
  canOpenOther: boolean,
  language?: SupportedStatusLanguage | null,
): string {
  const t = getPanelStrings(language ?? snapshot.language);
  const text = t.noLoomwork;
  const others = (snapshot.otherBoards ?? []).filter((board) => board.key !== null);
  const name = snapshot.project?.name ?? text.noProject;

  const othersHtml =
    canOpenOther && others.length > 0
      ? `<div class="no-loomwork-others">
          <h3>${escapeHtmlText(text.otherBoardsHeading)}</h3>
          <ul class="no-loomwork-list">
            ${others
              .map(
                (board) => `<li>
              <button type="button" class="btn btn-secondary btn-sm" data-open-board-key="${escapeHtmlText(board.key ?? '')}"
                aria-label="${escapeHtmlText(text.openBoardAria.replace('{name}', board.name))}"
                title="${escapeHtmlText(board.path)}">${escapeHtmlText(board.name)}</button>
            </li>`,
              )
              .join('')}
          </ul>
        </div>`
      : '';

  return `
    <section class="empty-screen no-loomwork">
      <div class="empty-card">
        <h2 class="no-loomwork-project" title="${escapeHtmlText(snapshot.project?.path ?? '')}">${escapeHtmlText(name)}</h2>
        ${snapshot.project ? `<p>${escapeHtmlText(text.body)}</p>` : ''}
        ${
          snapshot.project
            ? `<p class="no-loomwork-hint">${escapeHtmlText(text.commandLabel)}</p>
        <div class="no-loomwork-command">
          <code>${escapeHtmlText(INIT_COMMAND)}</code>
          <button type="button" id="btn-copy-init" class="btn btn-secondary btn-sm">${escapeHtmlText(text.copy)}</button>
        </div>`
            : ''
        }
        ${othersHtml}
      </div>
    </section>
  `;
}
