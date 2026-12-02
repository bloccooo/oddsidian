# Handoff: future work

What's still to do, and the agreed designs for it (last trimmed 2026-12-02).
What's already built, conventions and decisions: [README.md](README.md) and each
`plugins/<name>/README.md`. Concrete task lists: [todo.md](todo.md).

---

## 1. Next (in order, unless the user says otherwise)

1. Have the user try what's **built but untried in Obsidian**: odd-identity 0.1.0, odd-share
   0.1.1 + share site + Odd Manager 0.2.0 relay settings (steps in todo.md). Fix feedback.
2. Share-site leftovers ([SHARE-SITE.md](SHARE-SITE.md) phase 4: zip downloads, render cache,
   code highlighting) → phases 5–6.
3. **Presence**: built 2026-12-02 (P0–P4 + Odd Explorer badge API), untried in Obsidian: the
   user tries it (todo.md "Try Odd Presence"), then fix feedback. Design: [PRESENCE.md](PRESENCE.md).
4. The smaller items in todo.md ("Backlog").
5. **git-sync conflict resolution UI** (§2).
6. Backlog designs in §3: odd-doctor, big file warning. (Mentions and odd-activity are built, untried.)
7. **Odd Claude**: Claude Code chat panel (§4).
8. Manager: third-party community plugins pinned in the lock file and installed by the manager;
   anything unlisted gets disabled ("no plugin drift").
9. **Deploy the relay** (todo.md "Deploy") once the v1 of the suite is done. blocco-infra
   manifests are written but uncommitted.

Not picked for now: page history/restore, tasks, board view, templates, chat notifications,
audio viewer, `![[x.table]]` embeds, WASM encoder for animated GIFs, a `team-settings.json`
merged into `app.json` by the manager.

---

## 2. git-sync conflict resolution UI

- A small view to **accept current/incoming per file or per line**, for md and canvas.
  - md: line-level merge view (`@codemirror/merge`).
  - canvas: `.canvas` is JSON Canvas. **Don't merge line by line**; merge by node/edge id (keep
    both sides' new nodes; ask only when the same node or edge changed on both sides). Per-file
    current/incoming still offered.
  - Other/binary files: per-file current/incoming only.
- Never leave the repo half-rebased; plain-language explanations.

---

## 3. Backlog designs (agreed)

**Presence / soft lock** (medium-high): full plan in [PRESENCE.md](PRESENCE.md). Each Obsidian
broadcasts open pages, active (interacted in the last 2 min), unsaved edits; others show a
coloured initial (Odd Identity) next to files in the explorer (private DOM, fragile).
**Soft lock**: opening a page a teammate has open with unsaved/unsynced edits (or is typing in)
shows "Ada is editing this page". A warning, not a lock. To decide: also warn on first keystroke;
whether "has unsynced changes to this file" counts after they closed it.

**Odd Doctor `odd-doctor`** (easy/medium). Health check for the vault and this computer.
**Everything in its settings tab** (no ribbon, no panel); only a startup notice when something
important is wrong. Each check = one `Setting` row: ✓ / ⚠ / ✗, plain-language explanation,
**Fix** button when possible.
- Checks: git + git-lfs installed; vault = repo root, on `main`, no half-finished rebase;
  Restricted mode off; Obsidian version = `TESTED_OBSIDIAN_VERSION`; Odd Identity profile set;
  relay reachable + token valid; Odd plugins match the lock file; required `app.json` settings on
  (link updating, all extensions).
- **Broken links** in notes, canvases, `.table` files and comment threads (file → missing target,
  click opens the spot). Maybe later: orphan files, unused images.
- "Run checks" button; git/network checks run only then (and once quietly on startup).

**Big file warning in git-sync** (easy). Before committing, above a shared threshold (e.g. 100 MB):
"Big file: X is 350 MB. Everyone will have to download it. Push anyway / Leave it out (keep it
unsynced)". Optionally a hard cap.

**Odd Activity `odd-activity`**: **built 2026-12-02 (0.1.0), untried in Obsidian**; see its README. Design as
agreed (kept for reference). A full tab
"what happened", **in time order, newest first**. Opens at startup (personal setting, on by
default) and from a left-ribbon button.
- **Pinned on top**: only your **open mentions** (with their ✓). Everything else is one timeline.
- **Timeline items**: comments (new threads + replies, from `.comments/`), plugin & settings
  updates (lock-file diff → "Odd Table 0.3 → 0.4"; `.obsidian` changes → "shared settings
  changed"), file add/delete/edit/rename (`git log --name-status -M`). Authors: commit email →
  Odd Identity `email`, then `github`, then the raw git name. Ignored: `.people/` (profile changes),
  git-sync housekeeping, shares.
- **File changes are grouped by person + work session**: a session continues until the person
  pauses for more than **~7 h** (so 11pm–4am is one session). One collapsed summary per session
  ("edited Combat, Level 2 · added 12 pictures in Art/Concepts"), placed at the session's **last**
  change; click to expand. Day headers follow that end time.
  - A session running **longer than a day** is cut into one summary per day at that point.
  - **"Mark all as seen" cuts open sessions**: what you saw stays one (seen) summary; their later
    changes start a new session. These cut points live only in the local cache, so rebuilding the
    cache loses them (sessions regroup from git alone). Accepted.
- **Filter chips** at the top: All · Comments & mentions · Plugins & settings · Files.
- **How far back depends on density**: walk back until ~N file changes (setting: less / normal /
  more, default ~1000), at least 7 days, at most 6 months (setting). "Show older" goes further.
- **New vs seen**: nothing ever leaves the feed; seen items just lose the "new" look (slightly
  greyed). "Mark all as seen" button; clicking an item (or opening its comment thread anywhere)
  marks it seen. Ribbon button gets a dot while anything is unseen. "New" = **arrived** since,
  not written since: the seen point is a commit hash (`git log seen..HEAD`), comments keep a seen
  message count per thread. Per device, not synced. Mentions only go away through their own ✓.
- **Personal settings live on the device** (localStorage), not in `data.json` (committed, shared):
  open at startup, show my own activity, amount of history.
- **Ephemeral cache** in `.obsidian/plugins/odd-activity/cache.json` (already gitignored): parsed
  commits inside the window only; refresh reads just new commits, prunes what falls out. Never a
  permanent log. Refresh after each Sync pull and on window focus. Desktop only (needs git).
  Built differently: git is read through Odd Git Sync's new read-only `oddGitRead(args)` instead
  of moving its git helpers to `shared/`.
- Click → open the file / jump to the comment thread; deleted files greyed. Later: open the diff.

**Mentions in comments**: built 2026-12-02 in odd-comments 0.2.0 (see its README), untried in
Obsidian. Change from the first design: a reply does **not** close a mention, only ✓ (or resolving);
the count is a badge on the existing 💬 ribbon button (opens "For you"), not a separate "@" icon.

---

## 4. Odd Claude `odd-claude`: Claude Code chat panel (agreed 2026-12-02)

A Zed-style chat with Claude Code in the right sidebar. Medium: core in a few days, the rest
~1–2 weeks.

**Engine**
- **Claude Code only**, through the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`), pointed
  at the user's installed `claude` binary (`pathToClaudeCodeExecutable`; find it with the same
  PATH fix as `git-sync/src/git/exec.ts`). cwd = vault root. **Desktop only** (`isDesktopOnly`).
- First check: the SDK bundles into our single `main.js` when pointed at an external `claude`.
- Each teammate logs in to Claude Code themselves; the login lives outside the vault. If `claude`
  is missing, too old (minimum version check) or logged out → plain-language **setup card**
  ("Open Terminal, type `claude`, follow the login") with **Check again**.
- Usage limits → readable message with the reset time.

**Permissions**
- Edits, reads, searches: **auto-accepted** (no accept/reject of edits, no undo/checkpoints:
  people use git for that).
- Shell commands: approval card **Allow once / Always allow (this computer) / Deny**, with an
  optional reason sent back to Claude.
- Git: `git status|diff|log|show` allowed without asking; **every other git command denied
  outright** with a message ("git is read-only here; syncing is the Sync button"). Same rule
  written in the vault `CLAUDE.md`. Also deny edits inside `.git/` and `.obsidian/`.

**Settings**
- Model, fast mode, thinking, "always allow" choices are **personal → Obsidian localStorage**,
  never the plugin's `data.json` (that one is committed). Shared deny rules live in code.

**UI**
- `@` mentions of files. **Paste / drag-and-drop → reference chips** like Zed: dropping a file
  (explorer, tab) gives a file chip; pasting text copied from a note gives a `note.md:12–18`
  chip (remember file + lines on editor copy, match on paste), otherwise plain text.
- Tool calls as short one-line rows in plain language ("Edited *Meeting notes.md*"), expandable.
- Summarized thinking as a collapsed row (`display: "summarized"`).
- Pickers for model / fast mode / thinking. **Context size tracker** in tokens (used / window),
  no price.
- Stop button (Esc); typing while Claude works queues the next message.
- Answers rendered with Obsidian's `MarkdownRenderer` (wikilinks work); files Claude touched are
  clickable; a short **"Changed in this chat"** list at the end of each turn.
- **History popup** from the chat title at the top of the panel: list of chats, click to switch,
  × to delete (no confirm, a few seconds of "Undo" notice). Each row shows its state:
  never sent (draft) / running / waiting for approval / new answer (unread) / idle. Chats keep
  running in the background when you switch away. History = Claude Code's own session store
  (outside the vault, per person) + small per-chat metadata in localStorage.

**Vault**: a committed `CLAUDE.md` in cembro that explains the vault and the Odd file formats
(tables, comments, galleries, figma links…) and the read-only git rule. The user reviews and
commits it.

**Not wanted**: accepting edits, undo/checkpoints, "send selection to Claude" actions, agent
activity tracking, images / threads / branches as context, pausing git-sync (it's manual pull).
Not now: slash commands/skills, MCP servers, editing/retrying old messages.

**Build order**: (1) core: plugin + `claude` lookup, streaming chat, tool rows, command approval
+ git rules, stop/queue, setup card, limit messages; (2) input: `@`, chips, pickers + local
settings; (3) chats: history popup + states, context tracker, thinking rows, changed-files list;
(4) cembro `CLAUDE.md`.
