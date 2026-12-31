# ADR-0010 · One local web for every project, one board per project

- **Status:** Proposed · **Date:** 2026-12-30

## Context

A person runs several projects at once. Today each view guesses which one to
show:

- the Orca plugin falls back to another open project when the active one has no
  backlog, so it can show, and write to, a board that is not its own;
- `loomwork board --web` serves only the project of the current folder, on a
  new port and with a new token each time, so nobody keeps it open.

The Owner asked for two things: a view must never touch a board that is not its
own, and one web must cover every project, with a selector and a summary.

## Decision

**Isolation, in every host (plugin and web).**

- A project is identified by a `projectKey`. Every read, write and event
  carries it. The server side resolves the project from the key and refuses an
  unknown, foreign or missing key on a write with `PROJECT_MISMATCH`, writing
  nothing. No host keeps a "current project" to write to.
- The plugin follows the active Orca project. A project without Loomwork shows
  a screen that says so and lists the other boards. It never shows another
  project's board in its place.

**One local web.**

- `loomwork board --web` opens one web for all the registered projects of the
  machine. Run inside a project it opens on that project; run anywhere else it
  opens on the summary. A second run reuses the server that is already running.
- The registry is `projects.json` in the user's Loomwork configuration folder
  (`$XDG_CONFIG_HOME/loomwork`, or the equivalent of each system). It stores the
  path of each main checkout and its key. `init` and `board --web` add the
  project; `loomwork projects list|add|remove` manages it. Removing a project
  from the registry never touches its files.
- Projects open in Orca that have a backlog are offered to add, not added
  silently.
- The browser sends a `projectKey`, never a path. The server only opens
  registered backlogs.
- Each project has its own service and watcher. One that fails (moved folder,
  invalid file, newer schema) shows its error on its own card and the rest keep
  working.
- The web does not follow Orca's active project: it is a separate window with
  its own selector and an address per project.
- The security of the local board stays: `127.0.0.1` only, `Host` check and a
  random token. The token is exchanged for an `HttpOnly`, `SameSite=Strict`
  cookie on the first visit, so that it leaves the address bar and a reload
  works. Writes also need a header that a cross-site form cannot send.

**The screens** ([interactive mock-up](../design/web-hub.html)). Three places: a **summary** that starts with what waits for the
Owner (plans to approve, pull requests, blocked tickets) across projects; the
**board** of one project; and its **AI team**
([ADR-0011](0011-role-handover.md)). Empty columns shrink to a rail. The
interface language (`en`, `es`) is a setting of each host and changes only the
screens, never the project's files or the GitHub mirror.

## Alternatives

- **One web per project, as today:** simple, but there is no summary, and each
  project needs its own terminal, port and tab.
- **The web follows Orca's active project:** the page would change under the
  reader's hands, and it would not work without Orca.
- **Scanning the disk for projects:** slow, and it would list clones and
  backups that nobody asked to open.
- **A desktop application:** a second product to package and sign, for the same
  screens.

## Consequences

`@loomwork/web` gains a project layer (registry, one service per key) in front
of the current API, and `board-ui` stays a board of one project that does not
know about the others. `board --serve` (ADR-0009) does not change: it still
shows one project, read-only. The local web acts as the Owner in every
registered project, so its token is worth more than before; that is why it
leaves the address bar.
