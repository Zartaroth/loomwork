/**
 * The automation's precheck (lesson 5): deterministic work runs here, and the agent only wakes
 * when there are warnings. Orca runs the string in a POSIX shell: exit 1 skips the agent (the
 * sync is ok with no warnings), exit 0 wakes it (warnings, errors or output that is not JSON).
 * The binary is resolved like the plugin's sync trigger: `node_modules/.bin/loomwork`, then PATH.
 */
function script(root: string): string {
  return [
    'var cp=require("child_process"),fs=require("fs");',
    `var root=${JSON.stringify(root)};`,
    'var local=root+"/node_modules/.bin/loomwork";',
    'var bin=fs.existsSync(local)?local:"loomwork";',
    'var r=cp.spawnSync(bin,["sync","--json"],{cwd:root,encoding:"utf8"});',
    'var ok=false;',
    'try{var j=JSON.parse(r.stdout);ok=j.ok===true&&(j.result&&j.result.warnings||[]).length===0}catch(e){}',
    'process.exit(ok?1:0)',
  ].join('');
}

/** Quotes for a POSIX shell: single quotes, with each inner quote written as `'\''`. */
function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

export function buildPrecheck(root: string): string {
  return `node -e ${shellQuote(script(root))}`;
}
