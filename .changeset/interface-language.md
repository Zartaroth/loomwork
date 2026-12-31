---
'@loomwork/board-ui': patch
'@loomwork/orca-plugin': patch
'@loomwork/web': patch
'@loomwork/core': patch
---

Separate interface language (`auto`, `en`, `es`) from `project.language` across the Orca plugin (`language` setting under Settings → Loomwork) and web board (`ES / EN` header switch persisted in `localStorage`), translating all UI strings, known status columns, DoR warnings, transition reasons, and error codes while preserving custom column names, unsent form drafts on redraw, and `document.documentElement.lang`, and update remaining Spanish actor strings in `@loomwork/core` to English.
