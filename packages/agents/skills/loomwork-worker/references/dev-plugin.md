# Plugin development: use a `-dev` plugin id

A dev build of a plugin that uses the installed plugin id replaces the Owner's
installation and can leave them without a panel.

- Package a dev copy with `loomwork orca package --dev`. It writes a plugin with
  the `-dev` id and a "(dev)" name, in a symlink-free folder.
- Load that copy in Orca. Never load a build under the installed id.
- Regenerate every generated bundle with the package's build, and run its
  `bundle:check`: it rebuilds and compares, so a stale bundle fails.
- Orca refuses plugin folders that contain symlinks. The package command fails
  if any remain; do not work around it.
