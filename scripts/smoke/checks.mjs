// Pure checkers for the smoke test. They take plain data and return a list of
// problems (empty means fine), so they can be unit tested without a build.

const REQUIRED_FILES = [
  'package.json',
  'README.md',
  'LICENSE',
  'dist/loomwork.mjs',
  'dist/orca-plugin/orca-plugin.json',
];

const PLUGIN_RUNTIME_FILES = [
  'dist/orca-plugin/orca-plugin.json',
  'dist/orca-plugin/worker/worker.mjs',
  'dist/orca-plugin/panel/index.html',
  'dist/orca-plugin/panel/app.js',
  'dist/orca-plugin/panel/styles.css',
  'dist/orca-plugin/editor/index.html',
  'dist/orca-plugin/editor/app.js',
  'dist/orca-plugin/editor/styles.css',
];

const ALLOWED_FILES = new Set([
  'package.json',
  'README.md',
  'LICENSE',
  'dist/loomwork.mjs',
  ...PLUGIN_RUNTIME_FILES,
]);

/** Variable prefixes that would reach the Owner's Orca, GitHub or backlog. */
const FORBIDDEN_PREFIXES = ['ORCA_', 'GH_', 'GITHUB_', 'LOOMWORK_'];

/** What the smoke run itself sets; everything else must be absent. */
const ALLOWED_VARIABLES = new Set([
  'PATH',
  'HOME',
  'ORCA_CLI_COMMAND',
  'LOOMWORK_DISABLE_SYNC',
  'BACKLOG_DISABLE_PUSH',
  'GIT_CONFIG_NOSYSTEM',
  'LANG',
  'NO_COLOR',
  'npm_config_update_notifier',
  'npm_config_fund',
  'npm_config_audit',
]);

/**
 * @param {{ files: readonly string[], packageJson: Record<string, unknown> }} input
 * @returns {string[]}
 */
export function checkTarball({ files, packageJson }) {
  const problems = [];
  for (const file of files) {
    if (!ALLOWED_FILES.has(file)) {
      problems.push(`unexpected file: ${file}`);
    }
  }
  for (const file of REQUIRED_FILES) {
    if (!files.includes(file)) {
      problems.push(`missing file: ${file}`);
    }
  }
  const dependencies = Object.keys(packageJson.dependencies ?? {});
  if (dependencies.length > 0) {
    problems.push(`dependencies must be empty (found: ${dependencies.join(', ')})`);
  }
  return problems;
}

/**
 * The only environment the smoke test runs in. It never reads `process.env`,
 * so nothing from the caller (the Owner's HOME, Orca or GitHub) can leak in.
 *
 * @param {{ home: string, binDir: string, orcaCommand: string }} paths
 * @returns {Record<string, string>}
 */
export function buildSmokeEnv({ home, binDir, orcaCommand }) {
  return {
    PATH: binDir,
    HOME: home,
    ORCA_CLI_COMMAND: orcaCommand,
    LOOMWORK_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
    GIT_CONFIG_NOSYSTEM: '1',
    LANG: 'C.UTF-8',
    NO_COLOR: '1',
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  };
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ home: string, binDir: string, orcaCommand: string }} expected
 * @returns {string[]}
 */
export function checkEnvironment(env, { home, binDir, orcaCommand }) {
  const problems = [];
  if (env.HOME !== home) {
    problems.push(`HOME leaked from the caller: ${String(env.HOME)} (expected ${home})`);
  }
  if (env.PATH !== binDir) {
    problems.push(`PATH leaked from the caller: ${String(env.PATH)} (expected ${binDir})`);
  }
  if (env.ORCA_CLI_COMMAND !== orcaCommand) {
    problems.push(
      `ORCA_CLI_COMMAND leaked from the caller: ${String(env.ORCA_CLI_COMMAND)} (expected ${orcaCommand})`,
    );
  }
  for (const key of Object.keys(env)) {
    const forbidden = FORBIDDEN_PREFIXES.some((prefix) => key.startsWith(prefix));
    if (forbidden && !ALLOWED_VARIABLES.has(key)) {
      problems.push(`${key} leaked from the caller`);
    }
  }
  return problems;
}

/**
 * @param {readonly string[]} lines  one line per fake Orca call (the arguments)
 * @returns {string[]}
 */
export function checkOrcaLog(lines) {
  const problems = [];
  if (!lines.some((line) => line.startsWith('plugin install'))) {
    problems.push('the fake Orca never saw a plugin install');
  }
  for (const line of lines) {
    if (line.includes('--approve')) {
      problems.push(`the installer approved a plugin by itself: ${line}`);
    }
  }
  return problems;
}
