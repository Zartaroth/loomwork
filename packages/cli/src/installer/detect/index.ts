export { detectAll } from './detect-all.ts';
export { createRealDetectEnv, type CommandResult, type DetectEnv } from './env.ts';
export { detectGithub } from './github.ts';
export { detectOrca } from './orca.ts';
export { detectExisting, detectPackageManager } from './project.ts';
export { detectTools } from './tools.ts';
export type {
  DetectedTool,
  Detection,
  ExistingDetection,
  GithubDetection,
  OrcaDetection,
  PackageManager,
} from './types.ts';
