// Who is commenting on this device: the Odd Identity profile when that plugin is installed,
// else a name typed once and kept in this device's local storage.
import type { App } from "obsidian";
import { identityApi } from "@oddsidian/shared/identity";
import { loadLocal } from "@oddsidian/shared/obsidian";
import { askName } from "./compose";

const AUTHOR_KEY = "odd-comments:author";

/** Who wrote a message: the name as written, plus the Odd Identity profile id when there is one. */
export interface Author {
  author: string;
  authorId?: string;
}

export class Authors {
  constructor(private readonly app: App) {}

  /** Name typed in this plugin. Only used when Odd Identity isn't installed. */
  get localName(): string {
    return loadLocal(this.app, AUTHOR_KEY, "").trim();
  }

  set localName(name: string) {
    this.app.saveLocalStorage(AUTHOR_KEY, name.trim());
  }

  /** The person commenting on this device, or null if we don't know yet. */
  current(): Author | null {
    const api = identityApi(this.app);
    if (api) {
      const me = api.me();
      return me ? { author: me.name, authorId: me.id } : null;
    }
    const name = this.localName;
    return name ? { author: name } : null;
  }

  /** The current author, asking who they are (Odd Identity's setup, else just a name) if needed. */
  async ensure(): Promise<Author | null> {
    const known = this.current();
    if (known) return known;
    const api = identityApi(this.app);
    if (api) {
      const me = await api.setUp();
      return me ? { author: me.name, authorId: me.id } : null;
    }
    const name = await askName(this.app);
    if (name) this.localName = name;
    return name ? { author: name } : null;
  }
}

/** Just the author fields, in file order (no stray `authorId: undefined`). */
export function authorFields(a: Author): Author {
  return a.authorId ? { author: a.author, authorId: a.authorId } : { author: a.author };
}
