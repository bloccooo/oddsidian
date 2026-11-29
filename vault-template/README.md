# Team vault

Template for the team's Obsidian vault. Copy these files into the root of the vault repo.

1. Copy `dist/plugins/odd-manager/` from the monorepo (or the latest `odd-manager-x.y.z`
   GitHub release) into `.obsidian/plugins/odd-manager/` and commit it.
2. Each teammate: install git + git-lfs, clone the vault, open it in Obsidian,
   turn off **Restricted mode**, then set the **team token** in Settings → Odd Manager.
3. The manager installs everything listed in `.obsidian/team-plugins.json`.

Recommended: turn off automatic Obsidian updates and pin the same version for everyone
(some features rely on undocumented APIs).
