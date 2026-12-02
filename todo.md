# To do (share site, picked up 2026-11-30)

## Odd Agent 0.1.0: Claude chat, phase 1 (built 2026-12-02, untried in Obsidian)

Design: HANDOFF.md §4; details in `plugins/agent/README.md`.

- [ ] Try it in a test vault first (`pnpm dev-plugins <vault> --only agent`): setup card (rename
      `claude` away / log out), Check again, a chat that streams, tool rows, open a file from a row,
      a command approval (Allow once / Always allow / Deny with a reason), `git push` refused,
      edit in `.obsidian/` refused, Stop + Esc, queued message, usage-limit text, New chat.
- [ ] Outside the vault is always refused: ask it to read `~/.zshrc`, list `/`, `cat ../x`, and a
      sneaky one (a script in the vault that reads `/etc/hosts`: the sandbox must block it). Check
      ordinary commands still work in the sandbox (`ls`, `npm test`), and what network access
      sandboxed commands get by default (curl to a site): may need `sandbox.network` settings.
- [ ] Check `main.js` loads fine in Obsidian (SDK bundled, ~1.4 MB) and Claude Code starts from
      an Obsidian launched from the Dock (PATH).
- [ ] Commit + push (CI releases odd-agent 0.1.1), cembro: Update all, tick **odd-agent**.
- [ ] Phases 2–4 (HANDOFF.md §4).

## Git sync 0.5.0: conflict mode, phase 1 (built 2026-12-02, untried in Obsidian)

Design: HANDOFF.md §2.

- [ ] Commit + push (CI releases odd-git-sync 0.5.0) → cembro: Odd Manager → Update all.
- [ ] Try it with two clones of a test vault (not cembro): same line changed on both, Sync the
      second → conflict mode opens (orange bar, frame, ribbon, status bar, panel, banner, `!`).
- [ ] Sync / Get changes / Push / Discard say "paused"; Keep mine / theirs / both; Finish sync.
- [ ] Cancel everything → confirm → nothing changed; reload Obsidian mid-resolution → choices kept.
- [ ] Check the top bar doesn't hide tabs or the window drag area on macOS (private DOM).

## Git sync 0.6.0: line by line for text files, phase 2 (built 2026-12-02, untried in Obsidian)

- [ ] Commit + push (CI releases odd-git-sync 0.6.0) → cembro: Odd Manager → Update all.
- [ ] Clash a note with a second, non-clashing change on each side (e.g. both edit paragraph 2,
      only you edit the title, only the teammate edits the last line) → the resolver shows the
      teammate's version left, the result right; only paragraph 2 is highlighted; the title and
      last line are already combined on both sides.
- [ ] Use Ada's / Keep both above a clash; type freely on the right (undo works: Cmd+Z);
      Use this version → ✓; type again → the file is "Needs a look" again.
- [ ] Reload Obsidian mid-edit → the edited result is still there.
- [ ] Finish sync → the other clone gets exactly the result.
- [ ] Light and dark theme: colours readable; long notes: unchanged parts collapsed.
- [ ] Left and right stay lined up with the clash buttons in between (unverified: the
      buttons are block widgets only on the right).

## Odd Comments 0.3.0: draw on pictures (built 2026-12-02, not tried in Obsidian yet)

A comment thread on a picture can start with a drawing instead of (or as well as) text. It's a
normal thread: mentions, replies, panel, 💬 N count, Resolve. Resolve = the drawing disappears.

**Where:** pictures in Obsidian's own picture tab (view type `"image"`: png, jpg, webp, gif, bmp).
Not SVG / 3D / other files, not pictures embedded in notes, not the gallery lightbox, not the
share site. Drawings only on the first message of a thread.

**Starting:**

- The comment dialog for a whole picture file gets a **Draw instead** button. Text already typed
  is kept.
- The Comments panel gets **Draw on this file** next to _Comment on this file_ (pictures only).
- Started from the file list (right-click → _Add comment_): the picture opens in a tab, then draw mode.

**Draw mode** (floating toolbar over the picture tab):

- Colours: blue, red, green, yellow, black, white (black/white get a thin contrasting outline).
- Thickness slider (= font size for text). Tools: pencil, rectangle, circle, arrow, text.
- Undo, Clear, Cancel, and a text box (with @ mentions) + **Post**. Text is optional; a thread
  without text shows as "Drawing" in the panel.
- Pencil: draws freehand. Rect/circle/arrow: press, drag, release = placed from start to end.
- Text: drag a box, type in it; Enter stamps it, Shift+Enter new line, Esc cancels that box.
- Other threads' drawings are dimmed (~30%) while drawing.
- Leaving with unsaved strokes (Esc, closing the tab, switching file) → "Discard this drawing?".
  No drafts saved.
- Pointer events (mouse/pen/touch), but phones aren't a target: just must not break.

**Display:**

- One SVG layer over the `<img>`, kept aligned (ResizeObserver). All open threads' drawings,
  stacked oldest → newest, full opacity.
- Drawings ignore clicks (`pointer-events: none`): threads are opened from the panel only.
- Eye button in the tab header, only when the picture has drawings: hides/shows them for that
  tab; not remembered (reopening the tab shows them again).

**Storage** (in the thread JSON, no extra files, nothing in LFS):

```json
"drawing": { "w": 2048, "h": 1536, "shapes": [
  { "t": "pen", "c": "red", "s": 0.004, "p": [[0.12, 0.3], [0.13, 0.31]] },
  { "t": "rect" | "ellipse" | "arrow", "c": "blue", "s": 0.004, "a": [0.4, 0.2], "b": [0.6, 0.5] },
  { "t": "text", "c": "black", "s": 0.03, "a": [0.5, 0.5], "text": "too dark" } ] }
```

- Coordinates, stroke width and font size are fractions of the picture (0–1), rounded to 4
  decimals; pen strokes simplified (Ramer–Douglas–Peucker). `w`/`h` = picture size when drawn:
  if the aspect ratio changed since, show "The picture changed since this drawing".
- `parseThread` learns the `drawing` field (only user of the suite is on the latest version, so
  no compatibility work for older versions).

**Code** (`plugins/comments/src/`): `drawing/shapes.ts` (types, parse, normalise, simplify — no
`obsidian`, unit-tested), `drawing/render.ts` (shapes → SVG), `drawing/editor.ts` (draw mode +
toolbar), `drawing/overlay.ts` (attaches to `"image"` leaves on layout-change, like
`plugins/files/src/backdrop.ts`, eye button). Hooks in `compose.ts` (Draw instead) and `view.ts`
(Draw on this file). README section + manifest 0.3.0.

Also built (not in the plan above): comment cards in the panel show a small preview of the picture
with its drawing; leaving the tab while drawing asks **Post it** / **Discard**; tool, colour and
thickness are remembered until Obsidian restarts.

- [x] Build it (comments: format, types, 40 tests, build all pass).
- [ ] Commit + push (CI releases odd-comments 0.3.0), cembro → **Update all**.
- [ ] Check: each tool on a png and a webp, post with and without a message, @mention, reply,
      resolve (drawing goes), reopen (it's back), two drawings stacked, others dimmed while drawing.
- [ ] Check what was never seen running: drawing stays lined up when the tab is resized; placed text
      looks like what was typed in the box; toolbar fits in a narrow tab; Esc/Cancel discard prompt;
      closing the tab mid-drawing asks Post it / Discard; eye button hides, and resets on reopen;
      panel preview looks right.

## Odd Files 0.5.1 = File Views + File Info merged (done 2026-12-02)

New plugin `odd-files` (folder `plugins/files/`); `odd-file-views` and `odd-file-info` are retired
(`shared/src/retired.ts`). Odd Manager 0.2.3 turns off retired plugins before enabling the others,
so the old and new ones never run together.

- [ ] Commit + push (CI releases odd-files 0.5.1; 0.5.0 never showed in GitHub's release list).
- [ ] In cembro: Odd Manager → update the manager first, reload Obsidian → pin **odd-files** in
      the table → **Remove** on the Odd File Views and Odd File Info rows → push cembro.
- [ ] Check: code file, spreadsheet, SVG, 3D model, HTML, `.figma` (also `![[x.figma]]` in a note)
      all open; File info tab is there and switches by itself on a picture; _Settings → Odd Files_
      shows both sections. The background choice (paint bucket) resets once (new storage key).

## Odd File Views 0.4.2: frames on black/white backgrounds (done 2026-12-02)

- [ ] Commit + push (CI releases 0.4.2), **Update all**. Check black shows a white frame and white a
      black frame, on a PNG, an SVG and a 3D model (the frame must show over the 3D view too).

## Odd File Views 0.4.1: background button (done 2026-12-02)

Pictures and 3D models now sit on the page colour; a paint bucket button (top right) cycles page
colour → checkerboard → black → white, on SVGs, 3D models and Obsidian's own picture tabs.

- [ ] Commit + push oddsidian (CI releases odd-file-views 0.4.1), Odd Manager → **Update all**.
- [ ] Check: a transparent PNG, an SVG and a 3D model each show the button; clicking it changes
      all open tabs at once; it's remembered after a restart; turning File Views off removes the
      button from picture tabs.

## Odd File Views 0.4.0: 3D models (done 2026-12-02)

`.glb .gltf .fbx .obj .stl .dae` open in a 3D viewer (three.js, loaded on first use).

- [ ] Commit + push oddsidian (CI releases odd-file-views 0.4.0), Odd Manager → **Update all**.
- [ ] Try real team files: a glb with textures + animation, an fbx with `.tga` textures, an obj with
      `.mtl`. Turn, zoom, move, ↺, pause/play, resize the tab, open several 3D tabs, close them.
      Also a file inside a folder with spaces, and on the phone if you use one.
- [ ] Optional: add `*.stl` and `*.dae` to cembro's `.gitattributes` (LFS), like the vault template.

## Odd Manager 0.2.1: retired plugins (done 2026-12-02)

Retired plugins (`shared/src/retired.ts`, today only `odd-xlsx`) are hidden in Odd Manager unless
they're still pinned or installed; then a **Remove** button cleans them up. No need to delete the
odd-xlsx GitHub releases.

- [ ] Commit + push oddsidian (CI releases odd-manager 0.2.1).
- [ ] In cembro: Odd Manager → **Update manager**, reload Obsidian. The table shows odd-xlsx
      greyed out ("No longer used…") with **Remove** while its folder is still there. Click it:
      the row goes away and `.obsidian/plugins/odd-xlsx/` is deleted. Push cembro (manager files).

## Ship Odd File Views 0.3.0: spreadsheets + SVG (done 2026-12-02)

Odd Spreadsheet Preview (`odd-xlsx`) is now part of Odd File Views 0.3.0; SheetJS only runs the
first time a spreadsheet is opened. `.svg` files now open as a picture with a code switch.

- [ ] Commit + push oddsidian (CI releases odd-file-views 0.3.0; odd-xlsx gets no new release).
- [ ] In cembro: Odd Manager → **Update all**, then untick **odd-xlsx** in the team plugins table
      (it gets turned off for everyone). Push cembro.
- [ ] Check: an `.xlsx` opens as a table, a `.csv` too, **Edit as text** ↔ **Show as table** works.
      While odd-xlsx is still on, it keeps spreadsheets (File Views logs a warning and steps aside).
- [ ] Check SVG: single click opens the picture (checkerboard, click = actual size ↔ fit), **code**
      ↔ **Show the picture**, edit + save in the code view reloads the picture, double-click opens
      the default app. Turn File Views off → SVGs open in Obsidian's image view again.

## registry.json: CI's list of releases (built 2026-12-02)

GitHub's "list releases" API was stuck for over an hour, so Odd Manager didn't see new versions.
Now CI writes `registry.json` (from the git tags) to the fixed `registry` release after publishing;
relay, Odd Manager (0.2.4, no-relay mode) and `install.sh` read only that.

- [ ] Commit + push. Check the `Plugins` run: last step "Update the plugin registry", and a
      `registry` release with `registry.json` on the releases page.
- [ ] Restart `pnpm dev-relay` (it no longer needs `GITHUB_TOKEN`).
- [ ] Odd Manager → Refresh: odd-comments 0.2.1, odd-activity 0.1.0, odd-manager 0.2.4 show as Latest.
- [ ] blocco-infra `relay-deployment.yaml` still passes `GITHUB_TOKEN` (secret key `github-token`):
      unused now, remove it there before deploying.

## Try Odd Activity (0.1.0, built 2026-12-02)

- [ ] `pnpm install` (new workspace package `plugins/activity`; Claude added it to `pnpm-lock.yaml`
      by hand, the install should leave the lock file as is).
- [ ] Commit + push (CI releases odd-activity 0.1.0, odd-git-sync 0.4.1, odd-comments 0.2.1).
- [ ] In cembro: Odd Manager → Update all, tick **odd-activity** in the team plugins table, reload.
- [ ] The Activity tab opens at startup; the left-bar Activity button reopens it.
- [ ] First open: nothing is new. Have a teammate push (or push from another clone), Sync: their
      session shows as new (accent bar + dot, dot on the ribbon button); click it → grey.
- [ ] Filters; _Show files_ and click a file (opens in a new tab); a plugin update entry shows
      versions; a comment and a reply show; mentions pinned on top with ✓.
- [ ] Settings → Odd Activity: open at startup, show my own activity, how much, go back at most,
      Rebuild.

## Try mentions (odd-comments 0.2.0, built 2026-12-02)

- [ ] Commit + push oddsidian (CI releases odd-comments 0.2.0); in cembro, Odd Manager → Update all.
- [ ] In a reply, type `@` → teammates list (↑ ↓, Enter/Tab picks, Esc closes); send → coloured pill.
- [ ] Mention yourself: 💬 ribbon shows a count and opens _For you_; ✓ Mark as checked clears it,
      _Checked (undo)_ brings it back; resolving the comment clears it too.
- [ ] Badge tooltip on a page's 💬 mark shows `@Name`, not `<@id>`.

## Try Odd Presence (built 2026-12-02)

- [ ] `pnpm install` (the relay got the `ws` dependency; Claude couldn't install it from the sandbox).
- [ ] Commit + push oddsidian (CI releases odd-explorer 0.4.0, odd-git-sync 0.3.0, odd-share
      0.2.0, odd-identity 0.2.0, odd-presence 0.1.0).
- [ ] `pnpm dev-relay`; in cembro, Odd Manager → relay URL `http://localhost:8787`, Update all,
      tick **odd-presence** in the team plugins table, reload Obsidian.
- [ ] Without presence yet: file list marks of Git Sync (A/M/↑, ● on _collapsed_ folders only
      now) and Share's cloud still show (now drawn by Odd Explorer, at the right of the row).
- [ ] People button at the bottom of the left ribbon shows your avatar; click → menu.
- [ ] Settings → Odd Presence: status "Connected.", turn on **See yourself**: your avatar next to
      the open page (title + file list), with a dot after you edit it; collapse its folder → avatar
      on the folder. Wait out "Active for" (try 1 minute): the viewing avatar goes away.
- [ ] Warnings need a second computer: clone cembro into a scratch folder, open it as another
      vault, set up a **different** profile there, same relay settings. Edit a page in one
      (don't sync) and open it in the other → banner; edit it there too → warning sign.
- [ ] Stop Obsidian in one window: the other keeps showing its unsynced files, faded.
- [ ] Before pushing cembro: relay URL back to `https://oddsidian.blocco.studio`.

## Try Odd Share locally (built 2026-11-30)

Needs the local relay to have a clone of cembro, so the Gitea token steps below first.

- [ ] Commit + push oddsidian (CI releases odd-manager 0.2.0, odd-git-sync 0.2.7, odd-share 0.1.0).
- [ ] `pnpm dev-relay`, then in cembro: Odd Manager → **Update manager**, reload Obsidian.
- [ ] Settings → Odd Manager → **Relay**: "Use relay features" on, URL `http://localhost:8787`,
      vault name `cembro`, team token = `TEAM_TOKEN` (same as `VAULT_CEMBRO_TOKEN` locally).
      Click **Check**: expect "Connected ✓ … up to <commit>".
- [ ] Team plugins table → tick **odd-share** (and Update all for git-sync 0.2.7).
- [ ] Right-click a folder → **Share folder…** → New share. Expect: the share file is pushed,
      "Publish" runs, the link is copied. Open it in a browser.
- [ ] Try: a note with images / embeds / callouts / colours, a PDF, a sub-folder, a link to an
      unshared page (plain text), the end date, "Make a new link" (old one → "no longer
      shared"), Stop sharing, renaming a shared folder then Sync.
- [ ] Before pushing cembro: relay URL back to `https://oddsidian.blocco.studio` (the vault
      name `cembro` can stay).

Context: [SHARE-SITE.md](SHARE-SITE.md) (design + roadmap). Phases 1–2 (multi-vault relay +
vault pull pipeline) are coded and tested, not yet run against the real Gitea.

## Try it locally

- [ ] Create a **read-only Gitea token** for the cembro repo (git.blocco.studio → Settings →
      Applications, repository read scope).
- [ ] Add it to envi (tag `oddsidian`, "Blocco Vault") as `CEMBRO_GIT_TOKEN`.
      Optional: `CEMBRO_WEBHOOK_SECRET` if you want to test the webhook locally.
- [ ] `pnpm dev-relay`, then check the relay cloned cembro (expect `"head": "<commit>"`,
      `"error": null`):

  ```sh
  envi exec -- sh -c 'curl -s -H "Authorization: Bearer $TEAM_TOKEN" localhost:8787/api/vaults/cembro'
  ```

- [ ] Try "Publish now":

  ```sh
  envi exec -- sh -c 'curl -s -X POST -H "Authorization: Bearer $TEAM_TOKEN" localhost:8787/api/vaults/cembro/sync'
  ```

- [ ] Check Odd Manager still works against the local relay (same token).

## Review + commit

- [ ] Review and commit **oddsidian** (relay vault code, `shared/src/vaults.ts`,
      `SHARE-SITE.md`, `dev/`, README, HANDOFF, this file).
- [ ] Review **blocco-infra** (still uncommitted): `kubernetes/oddsidian/vaults-configmap.yaml`
      (new), per-vault env in `relay-deployment.yaml`, PVC 10Gi in `relay-volume.yaml`, new keys
      in `examples/oddsidian/secret-example.yaml`, plus the earlier relay manifests + ingress.

## Deploy (when ready)

- [ ] Cluster secrets: `github-registry`, and `oddsidian-secret` with `github-token`,
      `team-token`, `cembro-token` (`openssl rand -hex 32`), `cembro-git-token`,
      `cembro-webhook-secret` (`openssl rand -hex 32`).
- [ ] Set the relay image to the `sha-*` tag from CI (currently `:latest`), commit + push
      blocco-infra.
- [ ] Gitea → cembro repo → Settings → Webhooks → Add (Gitea type): URL
      `https://oddsidian.blocco.studio/api/vaults/cembro/webhook`, content type JSON, secret =
      `cembro-webhook-secret`, push events only. Push something and check the status route.
- [ ] Teammates' Odd Manager token → switch to `cembro-token` (the global one keeps working
      for the registry meanwhile).

## Next for Claude

Presence after Odd Share is tried: [PRESENCE.md](PRESENCE.md) (P0 done → P1 relay hub → P2–P4
plugin). Ask the open questions in its §6 first. Order of the bigger items: HANDOFF.md §1.

## Backlog (smaller items)

- [ ] **Odd Manager: make the update panel stand out.** When an update is available it must be
      obvious and draw attention (not just a row in the table).
- [ ] **Odd Explorer: hide more ribbon icons.** Like the Canvas icon (`hideCanvasRibbon`,
      `plugins/explorer/src/tidy/controller.ts`, private `workspace.leftRibbon.items`), add
      settings rows to hide the **Command palette** and **Quick switcher** icons (check their ids
      in the running Obsidian, probably `command-palette:…` / `switcher:…`).
- [ ] **UX pass on dead ends**: check that every error, empty list, missing file, offline relay…
      shows a decent plain-language message (and a next step when there is one).
- [ ] **Settings intro (do this last)**: every plugin's settings tab starts with a short, nice
      summary of what the plugin does (in a `Setting` row). Some already have one.
