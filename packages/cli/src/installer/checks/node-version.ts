/** Supports the `>=X[.Y[.Z]]` ranges used by `engines.node`; anything else is accepted. */
export function satisfiesNodeRange(version: string, range: string): boolean {
  const wanted = /^>=\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(range.trim());
  const actual = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (wanted === null || actual === null) {
    return true;
  }
  const need = [wanted[1], wanted[2] ?? '0', wanted[3] ?? '0'].map(Number);
  const have = [actual[1], actual[2], actual[3]].map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (have[index]! !== need[index]!) {
      return have[index]! > need[index]!;
    }
  }
  return true;
}
