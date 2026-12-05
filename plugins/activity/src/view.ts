import { folderOf } from "@oddsidian/shared";
// The Activity tab: open mentions pinned on top, then everything in time order, newest first.
import { commentsApi, mentionsAsNames, type OpenMentionInfo } from "@oddsidian/shared/comments";
import { personDisplay, renderAvatar } from "@oddsidian/shared/identity";
import { showFile } from "@oddsidian/shared/obsidian";
import { ItemView, type WorkspaceLeaf, getIcon, setIcon } from "obsidian";
import { describeVersionChange } from "./log";
import type ActivityPlugin from "./main";
import {
  type ChangeGroup,
  type CommentItem,
  type FilesItem,
  type Filter,
  type Item,
  type NetChange,
  type UpdateItem,
  changeName,
  displayName,
  groupChanges,
  localDay,
  matchesFilter,
  shortList
} from "./timeline";

export const ACTIVITY_VIEW_TYPE = "odd-activity";

const FILTERS: [Filter, string, string][] = [
  ["all", "All", "list"],
  ["comments", "Comments", "message-square"],
  ["files", "Files", "file-text"],
  ["updates", "Settings", "package"]
];
/** Per kind of file change, icon names to try (newer Lucide name first). */
const STATUS_ICON: Record<NetChange["status"], string[]> = {
  A: ["file-plus"],
  D: ["file-minus"],
  M: ["file-pen", "file-edit"],
  R: ["file-symlink"]
};
const MAX_MESSAGES = 3;
const AVATAR = 20;

/** The first icon this Obsidian knows (Lucide renamed a few over time). */
export function firstIcon(...ids: string[]): string {
  return ids.find((id) => getIcon(id)) ?? ids[0]!;
}

function time(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function dayLabel(ms: number, now: number): string {
  const day = localDay(ms);
  if (day === localDay(now)) return "Today";
  if (day === localDay(now - 24 * 3600_000)) return "Yesterday";
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" })
  });
}

export class ActivityView extends ItemView {
  /** Like any tab: a file clicked in the file explorer opens in this tab, replacing the activity. */
  override navigation = true;
  private filter: Filter = "all";
  private expanded = new Set<string>();

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: ActivityPlugin
  ) {
    super(leaf);
  }

  override getViewType() {
    return ACTIVITY_VIEW_TYPE;
  }

  override getDisplayText() {
    return "Activity";
  }

  override getIcon() {
    return firstIcon("house", "home");
  }

  override async onOpen() {
    this.contentEl.addClass("odd-activity");
    this.render();
  }

  render() {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    const page = root.createDiv({ cls: "odd-activity-page" });
    this.renderHeader(page);
    if (this.filter === "all" || this.filter === "comments") this.renderMentions(page);
    this.renderFeed(page);
    root.scrollTop = scroll;
  }

  // ------------------------------------------------------------ header

  private renderHeader(page: HTMLElement) {
    const { plugin } = this;
    const head = page.createDiv({ cls: "odd-activity-head" });
    const titles = head.createDiv({ cls: "odd-activity-titles" });
    const title = titles.createDiv({ cls: "odd-activity-title" });
    title.createEl("h2", { text: "Activity" });
    // Next to the title, not on a line of its own: nothing moves when it comes and goes.
    if (plugin.loading || plugin.warmingUp) {
      title.createSpan({ cls: "odd-activity-spinner", attr: { "aria-label": "Reading the history…" } });
    } else if (plugin.error) titles.createDiv({ cls: "odd-activity-status is-error", text: plugin.error });

    const actions = head.createDiv({ cls: "odd-activity-actions" });
    const fresh = plugin.items.some((i) => i.isNew);
    const mark = actions.createEl("button", { text: fresh ? "Mark all as seen" : "All seen" });
    mark.disabled = !fresh;
    mark.toggleClass("mod-cta", fresh);
    mark.toggleClass("odd-activity-all-seen", !fresh);
    mark.onclick = () => void plugin.markAllSeen();
    const refresh = actions.createEl("button", { cls: "odd-activity-icon-button", attr: { "aria-label": "Refresh" } });
    setIcon(refresh, "refresh-cw");
    refresh.disabled = plugin.loading;
    refresh.onclick = () => void plugin.refresh();

    const chips = page.createDiv({ cls: "odd-activity-chips" });
    for (const [filter, label, icon] of FILTERS) {
      const chip = chips.createEl("button", { cls: "odd-activity-chip" });
      chip.toggleClass("is-active", this.filter === filter);
      setIcon(chip.createSpan({ cls: "odd-activity-chip-icon" }), icon);
      chip.createSpan({ text: label });
      const count = plugin.items.filter((i) => i.isNew && filter !== "all" && matchesFilter(i, filter)).length;
      if (count) chip.createSpan({ cls: "odd-activity-chip-count", text: String(count) });
      chip.onclick = () => {
        this.filter = filter;
        this.render();
      };
    }
  }

  // ------------------------------------------------------------ pinned mentions

  private renderMentions(page: HTMLElement) {
    const api = commentsApi(this.app);
    const mentions = api?.myOpenMentions() ?? [];
    if (!api || !mentions.length) return;
    const box = page.createDiv({ cls: "odd-activity-mentions" });
    const title = box.createDiv({ cls: "odd-activity-mentions-title" });
    setIcon(title.createSpan(), "at-sign");
    title.createSpan({ text: mentions.length === 1 ? "1 mention for you" : `${mentions.length} mentions for you` });
    for (const m of [...mentions].reverse()) this.renderMention(box, m);
  }

  private renderMention(box: HTMLElement, m: OpenMentionInfo) {
    const row = box.createDiv({ cls: "odd-activity-mention" });
    const who = personDisplay(this.app, { id: m.message.authorId, name: m.message.author });
    renderAvatar(row, who, AVATAR).addClass("odd-activity-avatar");
    const body = row.createDiv({ cls: "odd-activity-body" });
    const line = body.createDiv({ cls: "odd-activity-line" });
    const what = line.createSpan();
    what.createSpan({ cls: "odd-activity-name", text: who.name });
    what.appendText(" mentioned you on ");
    this.threadLink(what, m.thread.path, m.thread.id);
    const when = Date.parse(m.message.at);
    if (Number.isFinite(when)) {
      line.createSpan({
        cls: "odd-activity-time",
        text: `${dayLabel(when, Date.now())}, ${time(when)}`
      });
    }
    body.createDiv({ cls: "odd-activity-message", text: this.plain(m.message.text) });
    const seen = body.createEl("a", { cls: "odd-activity-mark-seen", text: "Mark as seen", href: "#" });
    seen.setAttr("aria-label", "Done with it: it leaves this list");
    seen.onclick = (e) => {
      e.preventDefault();
      void this.plugin.markMentionSeen(m.thread.id, m.index);
    };
  }

  // ------------------------------------------------------------ the feed

  private renderFeed(page: HTMLElement) {
    const { plugin } = this;
    const items = plugin.items.filter((i) => matchesFilter(i, this.filter));
    const feed = page.createDiv({ cls: "odd-activity-feed" });
    if (!items.length) feed.createDiv({ cls: "odd-activity-empty", text: this.emptyText() });
    const now = Date.now();
    let day = "";
    for (const item of items) {
      const d = localDay(item.at);
      if (d !== day) {
        day = d;
        feed.createDiv({ cls: "odd-activity-day", text: dayLabel(item.at, now) });
      }
      this.renderItem(feed, item);
    }

    const foot = page.createDiv({ cls: "odd-activity-foot" });
    if (plugin.history.start) {
      foot.createDiv({
        text: `Showing since ${new Date(plugin.history.start).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`
      });
    }
    const older = foot.createEl("button", { text: "Show older" });
    older.disabled = plugin.loading || plugin.warmingUp;
    older.onclick = () => void plugin.showOlder();
  }

  /** Why the feed is empty: still loading or starting, the history can't be read, Comments is off, or a quiet time. */
  private emptyText(): string {
    const { plugin } = this;
    if (plugin.loading || plugin.warmingUp) return "";
    if (plugin.error) return "Nothing to show until the history can be read.";
    if (this.filter === "comments" && !commentsApi(this.app)) {
      return "Turn on Odd Comments to see comments and mentions here.";
    }
    return "Nothing here in this period.";
  }

  private renderItem(feed: HTMLElement, item: Item) {
    const row = feed.createDiv({ cls: `odd-activity-item is-${item.kind}` });
    row.toggleClass("is-new", item.isNew);
    row.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a, button")) return;
      void this.plugin.markItemSeen(item);
    });

    const avatars = row.createDiv({ cls: "odd-activity-avatars" });
    const authors = item.kind === "comment" ? item.authors : [item.author];
    for (const a of authors.slice(0, 3))
      renderAvatar(avatars, this.plugin.display(a), AVATAR).addClass("odd-activity-avatar");

    const body = row.createDiv({ cls: "odd-activity-body" });
    if (item.kind === "files") this.renderFiles(body, item);
    else if (item.kind === "update") this.renderUpdate(body, item);
    else this.renderComment(body, item);
    if (item.isNew) row.createDiv({ cls: "odd-activity-new-dot", attr: { "aria-label": "New" } });
  }

  private names(keys: string[]): string {
    const names = keys.map((k) => (this.plugin.isMine(k) ? "You" : this.plugin.display(k).name));
    if (names.length <= 2) return names.join(" and ");
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }

  private header(body: HTMLElement, who: string[], when: string): HTMLElement {
    const line = body.createDiv({ cls: "odd-activity-line" });
    line.createSpan({ cls: "odd-activity-name", text: this.names(who) });
    line.createSpan({ cls: "odd-activity-time", text: when });
    return line;
  }

  private renderFiles(body: HTMLElement, item: FilesItem) {
    const when = item.start === item.at ? time(item.at) : `${time(item.start)} – ${time(item.at)}`;
    this.header(body, [item.author], when);
    for (const group of groupChanges(item.changes)) this.renderGroup(body, item, group);
  }

  /** "[icon] edited Combat, Level 2 and 3 other pages": a short list opens the full one. */
  private renderGroup(body: HTMLElement, item: FilesItem, group: ChangeGroup) {
    const line = body.createDiv({ cls: "odd-activity-summary" });
    this.inlineIcon(line, ...STATUS_ICON[group.status]);
    line.appendText(`${group.verb} `);
    const list = shortList(group.changes);
    if (!list.cut) {
      group.changes.forEach((c, i) => {
        if (i > 0) line.appendText(i === group.changes.length - 1 ? " and " : ", ");
        this.changeLink(line, c);
      });
      return;
    }
    const key = `${item.key}:${group.status}`;
    const open = this.expanded.has(key);
    const toggle = line.createEl("a", { cls: "odd-activity-list-toggle", text: list.text, href: "#" });
    toggle.setAttr("aria-label", open ? "Hide the list" : "Show every file");
    toggle.toggleClass("is-open", open);
    toggle.onclick = (e) => {
      e.preventDefault();
      if (open) this.expanded.delete(key);
      else this.expanded.add(key);
      this.render();
    };
    if (!open) return;
    const files = body.createDiv({ cls: "odd-activity-files" });
    for (const c of group.changes) this.changeLink(files.createDiv({ cls: "odd-activity-file" }), c, true);
  }

  /** One changed file: a link to it, or struck out once deleted. `full`: with its folder. */
  private changeLink(parent: HTMLElement, c: NetChange, full = false) {
    if (c.status === "D") {
      parent.createSpan({ cls: "odd-activity-file-gone", text: full ? c.path : displayName(c.path) });
      return;
    }
    const label = full ? c.path : changeName(c);
    this.fileLink(parent, c.path, label);
    if (full && c.status === "R" && c.from) {
      parent.createSpan({ cls: "odd-activity-file-from", text: ` was ${c.from}` });
    }
  }

  private renderUpdate(body: HTMLElement, item: UpdateItem) {
    this.header(body, [item.author], time(item.at));
    if (item.pluginsChanged) {
      const line = body.createDiv({ cls: "odd-activity-summary" });
      setIcon(line.createSpan({ cls: "odd-activity-inline-icon" }), "package");
      line.createSpan({ text: "updated the team plugins" });
      if (item.plugins.length) {
        const list = body.createEl("ul", { cls: "odd-activity-versions" });
        for (const c of item.plugins) list.createEl("li", { text: describeVersionChange(c) });
      }
    }
    if (item.settings.length) {
      const line = body.createDiv({ cls: "odd-activity-summary" });
      setIcon(line.createSpan({ cls: "odd-activity-inline-icon" }), "settings");
      line.createSpan({ text: `changed shared settings: ${item.settings.join(", ")}` });
    }
  }

  /** "[icon] on Combat: the text". A run of several messages lists them under it. */
  private renderComment(body: HTMLElement, item: CommentItem) {
    const head = this.header(body, item.authors, time(item.at));
    if (item.resolved) head.insertBefore(createSpan({ cls: "odd-activity-tag", text: "resolved" }), head.lastChild);

    const many = item.authors.length > 1;
    const message = (parent: HTMLElement, m: CommentItem["messages"][number], cls: string) => {
      const el = parent.createSpan({ cls });
      el.toggleClass("is-new", m.isNew);
      if (many) el.createSpan({ cls: "odd-activity-name", text: `${this.names([m.author])}: ` });
      el.appendText(this.plain(m.text));
    };

    const line = body.createDiv({ cls: "odd-activity-summary" });
    this.inlineIcon(line, item.startsThread ? "message-square" : "reply");
    line.appendText("on ");
    this.threadLink(line, item.path, item.threadId, item);
    line.appendText(":");
    // On a canvas, the card's text doesn't help much.
    if (item.quote && !item.path.endsWith(".canvas")) body.createDiv({ cls: "odd-activity-quote", text: item.quote });

    const shown = item.messages.slice(-MAX_MESSAGES);
    if (item.messages.length === 1) {
      line.appendText(" ");
      message(line, item.messages[0]!, "odd-activity-message-inline");
      return;
    }
    if (shown.length < item.messages.length) {
      const n = item.messages.length - shown.length;
      const more = body.createDiv({ cls: "odd-activity-more" });
      this.threadLink(more, item.path, item.threadId, item, n === 1 ? "1 earlier message" : `${n} earlier messages`);
    }
    for (const m of shown) message(body, m, "odd-activity-message");
  }

  // ------------------------------------------------------------ helpers

  private plain(text: string): string {
    return mentionsAsNames(text, (id) => personDisplay(this.app, { id }).name);
  }

  private inlineIcon(parent: HTMLElement, ...ids: string[]) {
    setIcon(parent.createSpan({ cls: "odd-activity-inline-icon" }), firstIcon(...ids));
  }

  /** A clickable file name; opens in a new tab (this one stays). */
  private fileLink(parent: HTMLElement, path: string, label = displayName(path)) {
    const file = this.app.vault.getFileByPath(path);
    if (!file) {
      parent.createSpan({
        cls: "odd-activity-file-gone",
        text: label,
        attr: { "aria-label": "Not in the vault any more" }
      });
      return;
    }
    const a = parent.createEl("a", { cls: "odd-activity-file-link", text: label, href: "#" });
    if (label !== path && folderOf(path)) a.setAttr("aria-label", path);
    a.onclick = (e) => {
      e.preventDefault();
      void showFile(this.app, file, true);
    };
  }

  /**
   * The commented file's name (or `label`): opens the file in a tab and the Comments panel on that
   * conversation.
   */
  private threadLink(
    parent: HTMLElement,
    path: string,
    threadId: string,
    item?: CommentItem,
    label = displayName(path)
  ) {
    const file = this.app.vault.getFileByPath(path);
    if (!file) {
      parent.createSpan({
        cls: "odd-activity-file-gone",
        text: label,
        attr: { "aria-label": "Not in the vault any more" }
      });
      return;
    }
    const a = parent.createEl("a", { cls: "odd-activity-file-link", text: label, href: "#" });
    a.setAttr("aria-label", `Open ${path} and the conversation`);
    a.onclick = (e) => {
      e.preventDefault();
      if (item) void this.plugin.markItemSeen(item);
      const api = commentsApi(this.app);
      if (api?.showThread) api.showThread(threadId);
      else {
        void showFile(this.app, file, true);
        api?.openThread(threadId);
      }
    };
  }
}
