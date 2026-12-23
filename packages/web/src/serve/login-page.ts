const STYLE = `
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; }
  main { width: min(26rem, calc(100vw - 2rem)); }
  h1 { font-size: 1.4rem; margin: 0 0 1rem; }
  label { display: block; margin-bottom: .4rem; }
  input { width: 100%; box-sizing: border-box; padding: .6rem; font: inherit; }
  button { margin-top: 1rem; padding: .6rem 1.2rem; font: inherit; cursor: pointer; }
  .error { color: #b00020; margin: 0 0 1rem; }
`;

/** The viewer token form served at `GET /login`; `failed` shows the wrong-token message. */
export function renderLoginPage(failed: boolean): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<title>Loomwork Board · Sign in</title>',
    `<style>${STYLE}</style>`,
    '</head>',
    '<body>',
    '<main>',
    '<h1>Loomwork Board</h1>',
    failed ? '<p class="error" role="alert">That token is not valid.</p>' : '',
    '<form method="post" action="/login">',
    '<label for="token">Viewer token</label>',
    '<input id="token" name="token" type="password" autocomplete="off" required autofocus />',
    '<button type="submit">Sign in</button>',
    '</form>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
