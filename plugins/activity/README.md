# Odd Activity (`odd-activity`)

A tab with what the team did, newest first. Opens when Obsidian starts (your choice), and from
the **Activity** button (house icon) in the left bar (a dot on it means something new). Desktop only.

## What it shows

- **Mentions for you**, pinned on top: every comment where someone @mentioned you and you haven't
  marked as seen yet (Odd Comments). The file name opens the conversation; _Mark as seen_ under the
  message takes it off the list (it then shows in the timeline like any comment). While pinned,
  that message isn't repeated in the timeline.
- Then **one timeline**, newest first, with a header per day:
  - **Comments**: "💬 on Combat: the text" (a reply icon for replies). Clicking the file name opens
    it in a tab and the Comments panel on that conversation. A run of messages in one conversation
    is one entry (a new entry after a ~7 h pause, or where you'd already seen it), showing the last
    3 messages; "N earlier messages" opens the conversation.
  - **Plugins & settings**: "updated the team plugins: Odd Table 0.3.0 → 0.4.0" (from the lock
    file / Odd Manager's own files), "changed shared settings: editor, links & files".
  - **Files**, summed up per person and **work session**, one line per kind of change (added,
    deleted, edited, renamed), each with its icon: "edited Combat and Level 2". Each name opens
    the file in a new tab (deleted ones are struck out). Long lists are cut short ("p0.png,
    p1.png, p2.png and 9 other pictures"); clicking that opens the full list, one file per line.
    A session lasts until the person pauses for about 7 hours (so 11pm–4am is one), is cut by day
    when it runs longer than 24 hours, and is placed at its last change.
- **Filters**: All · Comments & mentions · Plugins & settings · Files.
- Left out: profile changes (`.people/`), shares, comment files themselves, plugin code, Git
  Sync's housekeeping.

## New and seen

- What **arrived** since you last looked is new: accent bar and dot. "Arrived" counts from git, not
  from dates, so a teammate who worked offline for a week and pushes today is still new.
- Click an entry (or open its comment thread anywhere) → seen. **Mark all as seen** → everything.
  Seen entries just turn grey: nothing leaves the feed.
- Marking things seen cuts a teammate's ongoing session in two: what you saw stays one entry, their
  later changes start a new one.
- Your own activity is never new. Mentions go away only through their own ✓.
- Per computer, not synced.

## How far back

Walks back until about N file changes are collected (_History to load_: less 300 / normal 1000 /
more 3000), but always covers the last 7 days and at most _Go back at most_ (1–12 months, default
6). A quiet vault shows months, a busy one about a week. **Show older** (bottom) doubles it for
this session.

## Storage

- **Settings** are personal: kept in this computer's local storage, not in `data.json` (which the
  team shares): open at startup, show my own activity, how much, how far back.
- **Cache** `.obsidian/plugins/odd-activity/cache.json` (gitignored like all plugin files except
  `data.json`): the parsed commits inside the window, plugin version changes, and where you marked
  things seen. Only new commits are read on refresh; older ones are dropped as they leave the
  window. _Settings → Reset activity page_ throws it away and reads the history again: safe, but the exact seen cut points are lost (the
  last "seen" commit and the seen comment counts are in local storage and survive).
- Refreshes after every Git Sync status update (sync, pull…), on window focus and every minute
  (a cheap `rev-parse HEAD` first), or with the _Refresh the activity_ command.

## Needs

- **Odd Git Sync** 0.4.1+: the history is read through its `oddGitRead(args)` (read-only git
  commands only, with its git path setting).
- **Odd Comments** 0.2.1+ for comments and mentions (`oddComments()` API, see
  `shared/src/comments.ts`). **Odd Identity** for names and colours (commit email → profile email,
  then GitHub/Gitea no-reply account, then name).
