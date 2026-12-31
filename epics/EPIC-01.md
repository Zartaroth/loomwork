---
id: EPIC-01
title: Reliable views, one board per project, easy AI handover
phase: 2
status: open
github:
  issue: 125
created:
  at: 2026-12-31T00:58:07.070Z
  by: orchestrator
history:
  - at: 2026-12-31T00:58:07.070Z
    by: orchestrator
    action: create
    to: open
---

Found while auditing Loomwork 0.2.2 with the Owner (2026-12-30): the plugin could show and change another project's board, its header was cut at sidebar width, the web board served a single project, and changing the AI behind a role was manual.

Goal: every view belongs to exactly one project, looks right at any width, and any AI tool can take over a role in one step.
