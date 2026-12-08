import { spawn } from 'node:child_process';

/**
 * Best-effort opens a URL in the user's default browser without blocking the CLI process.
 */
export function openBrowserUrl(url: string, platform: NodeJS.Platform = process.platform): void {
  const [command, args] =
    platform === 'darwin'
      ? ['open', [url]]
      : platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];

  try {
    const child = spawn(command, args, {
      stdio: 'ignore',
      detached: true,
    });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // Headless or restricted environments may lack a desktop opener
  }
}
