/** How to install each tool the installer can generate files for. */
const INSTALL_HINTS: Readonly<Record<string, string>> = {
  claude: 'npm install -g @anthropic-ai/claude-code (https://claude.com/claude-code)',
  codex: 'npm install -g @openai/codex (https://github.com/openai/codex)',
  antigravity: 'download Antigravity from https://antigravity.google',
  cursor: 'download Cursor from https://cursor.com',
};

/** Copilot lives inside the editor and cannot be detected from a terminal: it has no hint. */
export function installHint(tool: string): string | null {
  return INSTALL_HINTS[tool] ?? null;
}
