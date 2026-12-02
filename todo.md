# To do (share site, picked up 2026-11-30)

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
