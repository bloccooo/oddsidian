# Quality check plan

One step at a time, each in a **fresh session** (Sonnet, medium effort), on `main`, no worktree.
Paste the step's prompt as is. Read its report before starting the next step.
Run headless if you like (example for step 01): `claude -p "$(sed -n '/^### 01/,/^### 02/p' quality-check-plan.md)" --model sonnet`

## Steps

| #   | Step                                                                               | Report                     | Status |
| --- | ---------------------------------------------------------------------------------- | -------------------------- | ------ |
| 00  | Scan with tools: duplication, unused exports, cycles, audit, secrets, bundle sizes | `00-tools.md`              | DONE   |
| 01  | Architecture & security: relay, auth, tokens, how Odd Manager installs plugins     | `01-architecture.md`       | DONE   |
| 02  | Structure & duplication: what belongs in `shared/`, scattered conventions          | `02-structure.md`          |        |
| 03  | Code smells in the 6 largest files                                                 | `03-smells.md`             |        |
| 04  | git-sync data safety: Discard, conflicts, can lost work be recovered               | `04-gitsync-safety.md`     |        |
| 05a | UX edge cases: git-sync, manager, identity                                         | `05a-ux-sync.md`           |        |
| 05b | UX edge cases: comments, activity                                                  | `05b-ux-comments.md`       |        |
| 05c | UX edge cases: edits, presence, share                                              | `05c-ux-collab.md`         |        |
| 05d | UX edge cases: files, gallery, images                                              | `05d-ux-viewers.md`        |        |
| 05e | UX edge cases: table, explorer                                                     | `05e-ux-table-explorer.md` |        |
| 06  | Wording of all user-facing text (pulled into one file)                             | `06-text.md`               |        |
| 07  | Test gaps (manager first) + what deleting `plugins/agent` would touch              | `07-tests.md`              |        |
| 08  | Do README, HANDOFF, todo and plugin READMEs still match the code                   | `08-docs.md`               |        |
| —   | You + Claude: sort findings into `todo.md`, pick fixes                             | —                          |        |

## RULES (every prompt points here)

- Read-only. The only file you write is your report in `review/`. No tests, builds, installs,
  subagents or web.
- Read only the files your prompt lists. Outside that list: at most 5 extra files, only to resolve
  a specific import or check a specific claim. Prefer `grep -n` over opening whole files.
- Ignore `plugins/agent/` (retired), `node_modules/`, `dist/`, `.claude/`.
- Context: Obsidian plugins for a non-technical team; code conventions in `README.md` (read only
  its "Plugin development" and "Writing settings pages" sections if you need them). Pinned Obsidian version: `shared/src/obsidian-version.ts`.
- Report format, in `review/<file>`:
  1. Findings table, at most 12 rows, most severe first:
     `severity (critical/high/medium/low) | file:line | problem | concrete fix`
  2. **Looks sound**: at most 6 bullets, things you checked that are fine.
  3. **Verdict**: 3 lines.
- Only report what you saw in the code; mark anything inferred as "unverified". No style nits
  that prettier or the type checker would catch. Then stop.

## PROMPTS

### 05a · UX edge cases: git-sync, manager, identity

Read the RULES section of `quality-check-plan.md` and follow it.
Task: UX edge cases → `review/05a-ux-sync.md`.

Read only: `plugins/{git-sync,manager,identity}/src/**/*.ts` (skip `git/` internals in git-sync:
read `main.ts`, `view.ts`, `settings.ts`, `commit-modal.ts`, `resolve/view.ts`, `resolve/mode-ui.ts`)
and each plugin's `README.md`.

For every view, modal, settings tab and command, check these and report only the gaps:

1. **Missing pieces**: another Odd plugin it relies on is not installed/disabled; git or git-lfs
   not installed; not a git repo; no team token; no identity set.
2. **Empty states**: empty lists/tables show a short helpful line, not a blank area.
3. **Slow/stalled**: loading shows something; there's a timeout or a way out; buttons can't be
   double-triggered while busy.
4. **Errors**: shown to the user in plain words (not a raw stack/git message only), logged for
   debugging, and the UI recovers (not stuck in "Loading…").
5. **Offline / relay down**: what the user sees.
   Note in each row what the user sees today and what it should be.

### 05b · UX edge cases: comments, activity

Same as 05a, with: `plugins/{comments,activity}/src/**/*.ts` (focus on views, modals, settings,
`main.ts`; skip pure parsing/format files unless a UI bug leads there) and their `README.md`
→ `review/05b-ux-comments.md`. Extra checks: comment on a file that was renamed/deleted; a thread
whose author has no identity; very long threads.

### 05c · UX edge cases: edits, presence, share

Same as 05a, with: `plugins/{edits,presence,share}/src/**/*.ts` and their `README.md`
→ `review/05c-ux-collab.md`. Extra checks: sharing a note that's then deleted/renamed; presence
when the same person has two computers open; relay reachable but token wrong.

### 05d · UX edge cases: files, gallery, images

Same as 05a, with: `plugins/{files,gallery,images}/src/**/*.ts` (focus on `*/view.ts`, `main.ts`,
`settings.ts`, embeds; skip tokenizer/highlighter internals) and their `README.md`
→ `review/05d-ux-viewers.md`. Extra checks: huge files (big spreadsheet, heavy 3D model, large
folder of images), corrupt/unsupported file, lazy library failing to load, Figma link offline.

### 05e · UX edge cases: table, explorer

Same as 05a, with: `plugins/{table,explorer}/src/**/*.ts` and their `README.md`
→ `review/05e-ux-table-explorer.md`. `plugins/table/src/view.ts` is big: read it in parts and
focus on rendering of empty/invalid `.table` files and error paths. Extra checks: `.table` file
edited by two people (git merge result), unknown format version, broken links in cells.

### 06 · Wording of user-facing text

Read the RULES section of `quality-check-plan.md` and follow it.
Task: review the plain-language text users see → `review/06-text.md`.

First run this once and read **only its output** (don't open the source files, except to see
a cut-off string in context, max 10 times):

```sh
grep -rnE "new Notice\(|\.set(Text|Desc|Name|Placeholder|Tooltip|ButtonText|Title)\(|text: [\"'\`]|aria-label|title: [\"'\`]|throw new Error\(" plugins/*/src shared/src --include='*.ts' | grep -v -e '\.test\.ts' -e 'plugins/agent/' > "$TMPDIR/ui-strings.txt"; wc -l "$TMPDIR/ui-strings.txt"
```

Audience: non-technical teammates. Check for: jargon (git, commit, rebase, LFS, HEAD, token,
JSON, API, path) where a plain word works; raw error text shown as-is; messages that say
something failed but not what to do next; too long/tutorial-like; too terse ("Error", "Failed");
inconsistent names for the same thing across plugins (e.g. "note" vs "page", "sync" vs "push",
"team token" vs "token"); missing ending punctuation inconsistencies. Rows: the string's
`file:line` | problem | proposed rewrite. Up to 25 rows for this step (more useful than 12).

### 07 · Test gaps + removing plugins/agent

Read the RULES section of `quality-check-plan.md` and follow it.
Task: where missing tests are most risky → `review/07-tests.md`.

Read only:

- The list of test files: `find plugins shared relay -name '*.test.ts' -not -path '*/node_modules/*'`
- Test names only: `grep -rn "it(\|describe(" <test dirs>` (don't open test bodies)
- `plugins/manager/src/main.ts` (no tests at all) and the list of exported functions per plugin
  (`grep -n "^export function" -r plugins/*/src shared/src`)

Answer:

1. Manager: which logic is testable without Obsidian (version compare, lock file, retired filter,
   download/install steps) and the 5 tests worth writing first (name + what it asserts).
2. For each other plugin: the riskiest untested logic (data loss, wrong data written, sync), max
   2 per plugin. Ignore pure UI.
3. Removing `plugins/agent`: list everything that references it (grep `odd-agent`, `plugins/agent`,
   `claude-agent-sdk` across the repo except inside the folder itself): root `package.json`,
   lockfile, docs, `shared/src/retired.ts`, CI. Say which references must stay (e.g. the retired
   list, so Odd Manager can still offer **Remove**).

### 08 · Docs vs code

Read the RULES section of `quality-check-plan.md` and follow it.
Task: do the docs still describe what the code does → `review/08-docs.md`.

Read: `README.md`, `HANDOFF.md`, `todo.md`, `plugins/*/README.md`. Don't read source files:
check each concrete claim (command name, setting name, button label, file name, script, feature)
with a `grep -rn` in `plugins/*/src shared/src scripts relay/src`.

Report: claims that are wrong or outdated; features in code but not in any README (look at
`addCommand(`, `addRibbonIcon(` and settings names); todo items that look already done; things
repeated in several docs that will drift (suggest one place). Rows: `doc:line | claim | what
the code does | fix`.
