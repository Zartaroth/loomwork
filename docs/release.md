# Publishing Loomwork

The Owner's checklist to publish the `loomwork` package on npm and make the
repository public. Agents prepare it (LW-0044) and stop before step 2: only the Owner runs the steps below.

[ADR-0007](decisions/0007-node-cli-distribution-mit.md) keeps one published
package, `loomwork`. Every other workspace package and the root are
`private: true`, so `changeset publish` skips them. The CLI bundle has no
runtime dependencies.

## 1. Before you start

Versions are cut on `release/vX.Y.Z` with `pnpm version-packages` (it runs
`changeset version` and syncs `orca-plugin.json`), never with bare
`changeset version`.

- [ ] `develop` is green and the release PR (`release/vX.Y.Z`) is merged to `main`
      and tagged, as in [AGENTS.md](../AGENTS.md#rules) rule 3.
- [ ] The history audit in the LW-0044 Report has no finding marked _rotate_ or
      _rewrite history_, or you have decided what to do about it. A public
      repository exposes every branch and commit, including the `loomwork`
      branch.
- [ ] `package.json` of the CLI names you as `author` (set in v0.2.0, LW-0049).
- [ ] The name is still free: `npm view loomwork` answers `404`.
- [ ] From a clean checkout of `main`:

  ```bash
  pnpm install --frozen-lockfile
  pnpm lint && pnpm typecheck && pnpm test --force
  pnpm -r --if-present run bundle:check
  pnpm smoke
  ```

- [ ] Dry run. It must list only `LICENSE`, `README.md`, `package.json`,
      `dist/loomwork.mjs` and `dist/orca-plugin/**`:

  ```bash
  pnpm --filter loomwork run build
  cd packages/cli && npm publish --dry-run
  ```

## 2. Publish to npm

```bash
npm login                      # your account, with 2FA
pnpm changeset publish         # publishes `loomwork` only and creates the git tag
git push origin --tags         # `changeset publish` tags the release locally
```

To publish by hand instead, from `packages/cli`:

```bash
npm publish --access public    # --otp=<code> if 2FA asks for it
```

Check it from an empty folder:

```bash
npm view loomwork version
npx loomwork --help
```

## 3. Make the repository public

Only after the package is published and the audit is settled. Making it public
cannot be undone in practice: forks and caches keep a copy.

```bash
gh repo edit --visibility public --accept-visibility-change-consequences
```

## 4. README quick start, after publishing

Change the Quick start in [README.md](../README.md#quick-start) in a
`docs: …` PR. Replace

````md
`npx loomwork init` works after the first release. Until then, build the CLI
from source and run it from the repository you want to set up:

```bash
git clone https://github.com/Zartaroth/loomwork.git
cd loomwork && pnpm install && pnpm build
cd /path/to/your-repo
node /path/to/loomwork/packages/cli/dist/loomwork.mjs init
```
````

with a note that `npx loomwork init` works, and keep the build-from-source
block under a short "From source" heading for contributors. Add an npm badge
if you want one. Then tick "Publish on npm and make the repository public" in
[SDD 08 §8.2](sdd/08-delivery-plan.md#82-roadmap-after-v01) and resolve the
matching open question in the [SDD README](sdd/README.md#open-questions).

## If something goes wrong

- Wrong files in the tarball: `npm unpublish loomwork@X.Y.Z` works within 72
  hours; publish a patch afterwards.
- A secret turned up in the history: rotate it first, then decide on a history
  rewrite before step 3, never after.
