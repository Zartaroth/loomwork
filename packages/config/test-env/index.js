import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

/**
 * Isolated environment for tests that spawn a process (the Loomwork CLI, git through it, a script).
 *
 * The environment is built from scratch: it never spreads or copies `process.env`, so nothing from
 * the caller (the Owner's HOME, Orca, GitHub or backlog) can reach the child. PATH is a temporary
 * folder holding symlinks to only the programs the test needs, so `orca-ide`, `orca` and `gh`
 * cannot be found even when the machine has them.
 */

/** Programs every isolated PATH holds: the CLI runs on node and shells out to git and sh. */
const BASE_TOOLS = ['git', 'sh'];

/**
 * @typedef {object} IsolatedEnvOptions
 * @property {readonly string[]} [tools] Extra programs to link into the PATH folder (e.g. `ls`).
 * @property {string | null} [orcaCommand] Absolute path of the fake Orca CLI; omitted or null leaves `ORCA_CLI_COMMAND` unset.
 * @property {Readonly<Record<string, string>>} [extra] Variables the test sets on purpose (`INIT_CWD`, `TRACE_FILE`…).
 * @property {readonly string[]} [omit] Default variables to leave out (a test that exercises the real push, say).
 * @property {string} [root] Existing folder to build in; by default a new temporary folder.
 */

/**
 * @typedef {object} IsolatedEnv
 * @property {Record<string, string>} env The complete environment to pass to the child process.
 * @property {string} root Folder that holds `home/`, `bin/` and anything the test adds.
 * @property {string} home The temporary HOME.
 * @property {string} binDir The only PATH entry.
 * @property {() => void} cleanup Removes `root`.
 */

/**
 * Finds a program on the caller's PATH to link it. This is the only place that reads the
 * caller's PATH, and only to locate a binary, never to hand it on.
 *
 * @param {string} name
 * @returns {string | null}
 */
function locate(name) {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * @param {IsolatedEnvOptions} [options]
 * @returns {IsolatedEnv}
 */
export function createIsolatedEnv(options = {}) {
  const { tools = [], orcaCommand = null, extra = {}, omit = [], root: given } = options;
  const root = given ?? mkdtempSync(path.join(os.tmpdir(), 'lw-iso-'));
  const home = path.join(root, 'home');
  const binDir = path.join(root, 'bin');
  mkdirSync(home, { recursive: true });
  mkdirSync(binDir, { recursive: true });

  symlinkSync(process.execPath, path.join(binDir, 'node'));
  for (const name of new Set([...BASE_TOOLS, ...tools])) {
    const found = locate(name);
    if (found === null) throw new Error(`isolated env: "${name}" not found on the caller's PATH`);
    symlinkSync(found, path.join(binDir, name));
  }

  /** @type {Record<string, string>} */
  const env = {
    PATH: binDir,
    HOME: home,
    USERPROFILE: home,
    LOOMWORK_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
    GIT_CONFIG_NOSYSTEM: '1',
    LANG: 'C.UTF-8',
    NO_COLOR: '1',
  };
  if (orcaCommand !== null) env.ORCA_CLI_COMMAND = orcaCommand;
  for (const key of omit) delete env[key];
  Object.assign(env, extra);

  return { env, root, home, binDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/**
 * Writes an executable script (used by fake-tool writers built on top of this helper).
 *
 * @param {string} file
 * @param {string} content
 */
export function writeExecutable(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  chmodSync(file, 0o755);
}
