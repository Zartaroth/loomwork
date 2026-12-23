# Orca mode (Orca only)

These commands belong to the Orca orchestration CLI, not to `loomwork`. Other
tools use manual mode (ticket Log and comments, with the Owner relaying).

Your dispatch prompt names your session id, task id and dispatch id. Use them.

- Ask, then end your turn; Orca wakes you with the answer:
  `orca orchestration ask --from <session> --question "…"`
- Blocked and the coordinator must act:
  `orca orchestration send --type escalation --subject "Blocked: …" --body "…"`
- Passive progress that does not wake anyone:
  `orca orchestration task-update --note "…"`
- Finish with exactly one `worker_done` message: what you did, what you found,
  what is left. Use `--outcome failed` only when you could not finish at all.
- After `worker_done`, stop. Do not poll, sleep or keep checking the mailbox.
- Do not start helper agents unless the task asks for them.

Run `loomwork whoami` first: in Orca mode your identity comes from the session,
and a ticket must be assigned to your dispatch before you can `loomwork start`
it. If it is not, escalate; do not try to work around it.
