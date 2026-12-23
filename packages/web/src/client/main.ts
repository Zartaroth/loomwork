import { mountBoard } from '@loomwork/board-ui';
import { createWebBoardHost } from './host.ts';

function getBoardRoot(): HTMLElement {
  const el = document.getElementById('app');
  if (!el) {
    throw new Error('The #app container is missing.');
  }
  return el;
}

const token = new URLSearchParams(window.location.search).get('token') ?? '';
const readOnly =
  document.querySelector('meta[name="loomwork-board-mode"]')?.getAttribute('content') ===
  'read-only';
mountBoard(getBoardRoot(), createWebBoardHost(token, { readOnly }));
