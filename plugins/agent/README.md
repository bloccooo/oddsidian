# Odd Agent (`odd-agent`)

Chat with Claude Code about the vault, in the right sidebar (robot button in the left bar, or the
command _Open the Claude chat_). Desktop only. Design: HANDOFF.md §4.

**Status: stopped, deprecated (2026-12-04).** Phase 1 (core) was built but never tried in Obsidian.
Work on it has stopped: Odd Manager treats `odd-agent` as retired (`shared/src/retired.ts`), so
it's hidden, never installed, and offered for removal where it's still around. The code stays
here in case it's picked up again; to revive it, remove it from that list.

## Setup (each teammate)

The chat drives the `claude` program installed on the computer, logged in with the person's own
Claude account (the login lives outside the vault). When it's missing, too old (< 2.1.326) or
logged out, the panel shows a setup card with the steps ("Open Terminal, paste this…") and
**Check again**. Settings → Odd Agent shows what was found and takes a path when `claude` is
somewhere unusual.

Lookup order: the path from the settings, then `PATH` plus the usual install places
(`~/.local/bin`, `~/.claude/local`, Homebrew, npm/bun/volta…: Obsidian started from the Dock has a
bare `PATH`), then the login shell (`$SHELL -lic 'command -v claude'`, for nvm & co).
`claude auth status` is read best-effort; a login error during a chat also shows the card.

## What Claude may do

- Read, search and edit files **in the vault**: no questions (`permissionMode: "acceptEdits"`).
  People undo with git.
- **Shell commands**: an approval card, _Allow once_ / _Always allow_ (this exact command, on this
  computer) / _Deny_, with an optional "why" sent back to Claude.
- **git**: `status`, `diff`, `log`, `show` only; any other git command is refused with a message
  (also inside `bash -c "…"`, `eval`, `$(…)`). Files in `.git/` and `.obsidian/` can't be edited.
  These hard rules run as a PreToolUse hook, so the person's own Claude Code allow rules can't get
  around them. They're also in the instructions added to Claude Code's system prompt.
- **Nothing outside the vault, ever** (refused, not asked): file tools pointing outside it (also
  through links, `../`, `~`, absolute globs), and shell commands naming a path outside it (`/etc`,
  `~`, `../x`, `$HOME`, `cd` alone). Behind that, Claude Code's own fences:
  `blockReadsOutsideWorkingDirectories` / `blockWritesOutsideWorkingDirectories`, and shell
  commands run in Claude Code's sandbox (`allowUnsandboxedCommands: false`; if the sandbox can't
  run, the chat won't start). Windows has no sandbox: no shell commands there.
- **Add-ons** (MCP tools the person connected to their own Claude Code): approval card. It only
  shows facts, since an add-on can do anything: "Claude wants to use **Slack**: send message"
  (read from the tool name), a fixed note "An add-on you connected. It isn't limited to this
  vault.", and a folded **What it sends** with the input. Other unknown tools: approval card.

## The chat

- Answers stream in and are rendered as Obsidian markdown (wikilinks open notes).
- Tool calls are one plain-language line ("Edited _Meeting notes.md_", "Ran a command: …"); click to
  see the input and output. File names open the note.
- **Stop** button / **Esc**; messages typed while Claude works are queued ("Next: …", × to drop).
- Usage limits → "You've used up your Claude allowance for now. It comes back at 16:30."
- **New chat** (pen button). One Claude Code process per chat; if it quits, the next message
  starts it again with `resume` so the chat continues.

## Code

- `src/chat/rules.ts`: permission rules, shell command parsing (git rule).
- `src/chat/transcript.ts`: Claude Code messages → chat items; `describe.ts` (tool lines),
  `limits.ts` (limit/error text).
- `src/chat/session.ts`: one chat (SDK `query` with a streaming input, approvals, stop, queue).
- `src/claude/find.ts`: finding `claude`, version and login checks.
- `src/view/`: the panel, items, setup and approval cards.

All of `src/chat` and `src/claude` is Obsidian-free and tested (`test/`).

**SDK**: `@anthropic-ai/claude-agent-sdk` is bundled into `main.js` (~1.4 MB) and always pointed at
the teammate's own `claude` (`pathToClaudeCodeExecutable`); the SDK's platform binaries are never
used. Personal settings (always-allowed commands, `claude` path) live in local storage.

No private Obsidian APIs.

## Not yet (later phases, HANDOFF.md §4)

- Phase 2: `@` file mentions, file/selection chips (paste, drag and drop), model / fast mode /
  thinking pickers.
- Phase 3: chat history popup with states, context size tracker, thinking rows, "Changed in this
  chat" list.
- Phase 4: the vault's `CLAUDE.md` in cembro.
