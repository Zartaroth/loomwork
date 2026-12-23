# Example project

The example project is not committed. It is produced from the packed CLI, so it
cannot drift from what a user installs:

```bash
pnpm install
pnpm smoke --keep ./examples/demo   # examples/demo/ is gitignored
```

`pnpm smoke` builds the CLI, packs it with `npm pack`, installs the tarball into
an empty git project and runs the installer and the main workflow. It always
runs in a clean sandbox: a temporary `HOME`, a `PATH` with only `node`, `npm`,
`npx`, `git` and `sh`, a fake Orca and no GitHub variables, so it never touches
your Orca, GitHub or this repository. Without `--keep` the temporary folders are
removed.

## What to look at in `examples/demo`

- `.loomwork/`: the backlog (`loomwork.yaml`, phases, the first ticket and a
  second ticket in `ready`).
- `docs/`: the constitution and SDD drafts the installer writes.
- `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.cursor/`: the generated agent files.
- `orca.yaml`: the Orca workspace settings.
- `.loomwork-cache/`: the Orca plugin package, which the fake Orca never installs.

Try it from inside the folder:

```bash
cd examples/demo
npx loomwork board
npx loomwork check
```
