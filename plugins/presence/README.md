# Odd Presence (`odd-presence`)

See which notes your teammates are on and which have changes not synced yet, and get warned
before you both edit the same note. Design and protocol: [PRESENCE.md](../../PRESENCE.md).

## What it shows

- **Avatars** (Odd Identity initial + colour) next to a note in the file list and next to the
  note title when a teammate is **looking at it** (it's on their screen and they've used
  Obsidian in the last few minutes), or has **unsynced changes** to it (small orange dot). Faded:
  their computer is offline but still has unsynced changes. Collapsed folders show who's inside.
- **Warning sign** when 2 computers (yours included) have unsynced changes to the same note:
  one of you will have to redo their changes.
- **Banner** on a note another computer hasn't synced: "Ada has changes to this note that
  aren't synced yet…". **Got it** hides it until someone else joins in. If you start changing
  the note while the banner isn't showing, a notice tells you once.
- **People button** (Odd Identity, bottom of the left ribbon): who's here and on which note.

## What it tells teammates

The files on your screen (the visible tab of each tab group, not background tabs), whether
you're active (a key, click, scroll or touch in the last _N_ minutes, team setting, default 5),
and your unsynced files (from Odd Git Sync: not committed, or committed but not pushed).
Nothing else; file contents never leave your computer.

## Settings

- **Show me to teammates** (just for you): off = teammates see nothing about you; you still see them.
- **See yourself** (just for you): shows this computer like a teammate, to try it alone.
  Warnings still need another computer.
- **Active for (minutes)** (team, in the committed `data.json`).
- Connection status (with **Reconnect**) and who's here.

## Needs

- Odd Manager with relay features on (URL, vault name, team token): the connection.
- Odd Identity with a profile: who you are.
- Odd Git Sync for unsynced files (desktop); Odd Explorer for the file list avatars. Without
  them, the rest still works.

## How it works

A WebSocket to the relay (`/api/vaults/<vault>/presence`), token in the first message. The
relay keeps everything in memory; it remembers a disconnected computer's unsynced files for
7 days (lost if the relay restarts). Reconnects by itself (1 s → 1 min, and right away when the
window gets focus; gives up on a connection attempt after 15 s). A refused team token stops the
retries until the relay settings change. Each computer has a random id per vault (local storage `odd-presence:client`).

Private APIs used: the view header's `.view-header-title-container` and `.view-header`
(avatars, banner; guarded), the plugin registry through `pluginMethod`/`callPlugins`.
