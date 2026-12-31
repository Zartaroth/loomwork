# Using Loomwork day to day

English · [Español](guide.es.md)

For the **Owner**: the person who decides what gets done. Every command runs
inside the project. If Loomwork is a dependency of the project, put `npx` or
`pnpm` in front.

## In one minute

1. You ask the orchestrator for something, in its chat, in plain words.
2. It writes tickets and gives them to other AIs, each in its own copy of the
   code.
3. Each one opens a pull request; the orchestrator reviews it.
4. You decide what only you can decide, and follow the work on the board.

You never edit `.loomwork/` by hand.

## Start a project

```bash
cd my-project
npx loomwork init
```

It asks about the project, the AIs you have and the language. In a repository
with code, choose **Adopt**. Then open a chat of your orchestrator in the
project's main folder and tell it what you want.

## See the work

| Where          | How                                            | Good for                               |
| -------------- | ---------------------------------------------- | -------------------------------------- |
| Orca, sidebar  | The **Loomwork** panel                         | Following the work while you chat      |
| Orca, large    | Command **Loomwork: open board**               | Moving and creating tickets            |
| Browser        | `loomwork board --web` in the project's folder | A full screen, or working without Orca |
| Terminal       | `loomwork board`, `loomwork list`              | A quick look                           |
| GitHub Project | `loomwork sync` keeps it up to date            | Sharing it; it is a read-only copy     |

The browser board opens on its own and works until you press `Ctrl+C`. In it and
in the plugin **you act as the Owner**: what you change is real. The address
carries a key, so do not share it.

## What waits for you

- **Plan review:** a large ticket does not start until its plan is approved.
  The orchestrator normally does it, and asks you if the decision is yours.
- **Blocked:** the ticket says why.
- **In review:** a pull request is open. The Owner merges, unless `workflow.merge`
  gives it to the orchestrator.
- **Proposals:** ideas from the workers. Approve or reject them.

## What to say to the orchestrator

- "Add a customer export. Ask me what you do not know."
- "What is in progress, and what do you need from me?"
- "Stop after the current ticket."
- "From now on, do X. Write it in AGENTS.md." A rule that stays only in the chat
  is lost when the AI changes.

## Change an AI

The roster in `loomwork.yaml` says which AI plays each role. The tickets, the
rules and the documents belong to the project, so they stay.

```bash
loomwork roster show
loomwork roster set builder codex --model <model> --effort <level>
loomwork agents check
```

`roster set` checks the tool, warns if it is not installed, drops the model of
the previous AI, and writes the instructions of the new one (it lists the files
it changed). Tools: `claude`, `codex`, `antigravity`, `cursor`, `copilot`,
`windsurf`, `aider`, `zed`.

**A worker:** nothing else. The next dispatch uses the new AI.

**When a limit runs out:** list substitutes in order of preference:
`loomwork config set roster.builder.fallback '[{"tool":"claude"}]'`. `loomwork roster fallback builder` says which
one it would use, the first that is installed; `--use` applies it, and the AI it
replaces goes to the end of the list, so you can go back. Nothing switches by
itself.

**Who merges:** you, by default. To let the orchestrator merge, run
`loomwork config set workflow.merge '"orchestrator"'` and then
`loomwork agents sync`: every instruction says it.

**The orchestrator:**

1. Ask the current one: "Write in AGENTS.md and in the tickets everything the
   next orchestrator needs."
2. Change `roster.orchestrator` (`loomwork config set roster.orchestrator '{"tool":"codex"}'`, then `loomwork agents sync`) and commit the generated files.
3. Close the old chat. Two orchestrators at once get in each other's way.
4. Open the new AI in the project's **main folder** and say: "You are the
   orchestrator of this project. Load the loomwork-orchestrator skill, run
   `loomwork whoami` and `loomwork board`, and tell me what is pending."
5. `whoami` must answer `orchestrator`. Outside Orca it says `owner`: start the
   AI with `LOOMWORK_ROLE=orchestrator` set.

A single command for this is on the way
([ADR-0011](decisions/0011-role-handover.md)).

## Update

```bash
npm install --save-dev loomwork@latest   # or pnpm add -D loomwork@latest
npx loomwork upgrade
```

`upgrade` updates the backlog, the instructions and the Orca plugin. If the
plugin asks for new permissions, Orca asks you to approve them.

## When something looks wrong

| What you see                            | What to do                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------- |
| The panel shows another project         | Fixed after 0.2.2: update. Until then, check the name in the header before you write     |
| The panel is cut off                    | Fixed after 0.2.2: update. Until then, widen the sidebar or use **Loomwork: open board** |
| GitHub is out of date                   | `loomwork sync`                                                                          |
| An AI cannot do something with a ticket | `loomwork whoami` in its folder says which role it has                                   |
| You are not sure the backlog is sound   | `loomwork check`                                                                         |
| An AI ignores the rules                 | `loomwork agents check`, then `loomwork agents sync`                                     |

More: [roles and workflow](sdd/03-roles-and-workflow.md),
[backlog](sdd/04-backlog-model.md), `loomwork --help`.
