# Publishing Loomwork

How to publish a new version of the `loomwork` package on npm. Agents prepare
the release and stop before step 2: only the Owner publishes. The first
published version was `0.2.2`, on 2026-12-23, when the repository also became
public.

[ADR-0007](decisions/0007-node-cli-distribution-mit.md) keeps one published
package, `loomwork`. Every other workspace package and the root are
`private: true`. The CLI bundle has no runtime dependencies.

## 1. Before you start

Versions are cut on `release/vX.Y.Z` with `pnpm version-packages` (it runs
`changeset version` and syncs `orca-plugin.json`), never with bare
`changeset version`.

- [ ] The release PR (`release/vX.Y.Z`) is merged to `main` and tagged, as in
      [AGENTS.md](../AGENTS.md#rules) rule 3.
- [ ] The version is new: `npm view loomwork versions` does not list it. npm
      never accepts the same version twice, not even after unpublishing it.
- [ ] From a clean checkout of `main`, where `git describe --tags` prints the
      version you are about to publish:

  ```bash
  pnpm install --frozen-lockfile
  pnpm build
  pnpm lint && pnpm typecheck && pnpm test --force
  pnpm -r --if-present run bundle:check
  pnpm smoke
  ```

- [ ] Dry run. It must list only `LICENSE`, `README.md`, `package.json`,
      `dist/loomwork.mjs` and `dist/orca-plugin/**`:

  ```bash
  cd packages/cli && npm publish --dry-run
  ```

## 2. Publish

From `packages/cli`:

```bash
npm login                      # your account, with 2FA
npm publish --access public    # --otp=<code> if 2FA asks for it
```

Publishing does not build: it uploads the `dist/` left by step 1. The `vX.Y.Z`
tag already exists, so there is nothing else to tag.

## 3. Check it

npm answers "Your package is being processed and may take a few minutes to
become available". Wait until this prints the new version (the first
publication took about four minutes):

```bash
npm view loomwork version --prefer-online
```

Then, from an empty folder:

```bash
npx loomwork@latest --version
npx loomwork@latest --help
```

While npm processed the first publication, it served an empty `0.0.0-stage`
placeholder and `npx loomwork` failed with "could not determine executable to
run". That is not a broken package: wait, and do not publish again.

## If something goes wrong

- Wrong files in the tarball: publish a patch, and mark the bad version with
  `npm deprecate loomwork@X.Y.Z "<reason>"`. `npm unpublish loomwork@X.Y.Z`
  works within 72 hours, but it breaks whoever already installed it.
- A secret in the repository or in a published version: rotate it at once. Both
  are public, so removing it from the history does not make it safe again.
