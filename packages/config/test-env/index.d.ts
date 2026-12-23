export interface IsolatedEnvOptions {
  /** Extra programs to link into the PATH folder (e.g. `ls`). */
  tools?: readonly string[];
  /** Absolute path of the fake Orca CLI; omitted or null leaves `ORCA_CLI_COMMAND` unset. */
  orcaCommand?: string | null;
  /** Variables the test sets on purpose (`INIT_CWD`, `TRACE_FILE`…). */
  extra?: Readonly<Record<string, string>>;
  /** Default variables to leave out (a test that exercises the real push, say). */
  omit?: readonly string[];
  /** Existing folder to build in; by default a new temporary folder. */
  root?: string;
}

export interface IsolatedEnv {
  /** The complete environment to pass to the child process. */
  env: Record<string, string>;
  root: string;
  home: string;
  binDir: string;
  cleanup(): void;
}

export function createIsolatedEnv(options?: IsolatedEnvOptions): IsolatedEnv;
export function writeExecutable(file: string, content: string): void;
