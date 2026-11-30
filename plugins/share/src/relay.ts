import { type RelayConnection, VAULT_API_PATHS, type VaultStatus } from "@oddsidian/shared";
import { requestUrl } from "obsidian";

/** Asks the relay to fetch the vault now ("Publish now"); resolves with its status afterwards. */
export async function publishNow(c: RelayConnection): Promise<VaultStatus> {
  return call(c, "POST", VAULT_API_PATHS.sync(c.vault));
}

/** The relay's copy of the vault: which commit it serves and whether the last fetch worked. */
export async function relayStatus(c: RelayConnection): Promise<VaultStatus> {
  return call(c, "GET", VAULT_API_PATHS.status(c.vault));
}

async function call(c: RelayConnection, method: "GET" | "POST", path: string): Promise<VaultStatus> {
  const res = await requestUrl({
    url: c.url + path,
    method,
    headers: { Authorization: `Bearer ${c.token}` },
    throw: false
  });
  if (res.status === 401) {
    throw new Error("The relay refused the token for this vault (Settings → Odd Manager → Relay).");
  }
  // 502 = the relay answered but couldn't fetch the vault: the status explains why.
  if (res.status >= 400 && res.status !== 502) throw new Error(`Relay error ${res.status}`);
  return res.json as VaultStatus;
}
