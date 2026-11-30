# To do (share site, picked up 2026-11-30)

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

## Next for Claude: presence (user's pick), then phase 3

**Presence** first: [PRESENCE.md](PRESENCE.md) (P0 relay connection settings → P1 relay hub →
P2–P4 plugin). Ask the open questions in its §6 first. Before that, try **odd-identity 0.1.0**
in cembro (pin it in Odd Manager, set up your profile, check comment badges).

### Then: share-site phase 3

Share file format in `shared/` (`.shares/<slug>.json`: types, validation, token generation,
rename helpers, tests) + the new **odd-share** plugin: Share/Unshare menus, Shares side panel,
page header button + Copy link, explorer badge, push the share file immediately via git-sync,
Publish now, Reset link, vault display name setting.
