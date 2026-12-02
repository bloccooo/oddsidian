// The Activity tab: open mentions pinned on top, then everything in time order, newest first.
import { commentsApi, mentionIds, mentionsAsNames, type OpenMentionInfo } from "@oddsidian/shared/comments";
import { personDisplay, renderAvatar } from "@oddsidian/shared/identity";
import { ItemView, type WorkspaceLeaf, setIcon } from "obsidian";
import { describeVersionChange } from "./log";
import type ActivityPlugin from "./main";
import {
  type CommentItem,
  type FilesItem,
  type Filter,
  type Item,
  type NetChange,
  type UpdateItem,
  displayName,
  folderOf,
  localDay,
  matchesFilter,
  summarize
} from "./timeline";

export const ACTIVITY_VIEW_TYPE = "odd-activity";

const FILTERS: [Filter, string, string][] = [
  ["all", "All", "list"],
  ["comments", "Comments & mentions", "message-square"],
  ["updates", "Plugins & settings", "package"],
  ["files", "Files", "file-text"]
];
const STATUS_LABEL: Record<NetChange["status"], string> = { A: "Added", M: "Edited", R: "Renamed", D: "Deleted" };
const MAX_MESSAGES = 3;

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
    return "activity";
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
    titles.createEl("h2", { text: "Activity" });
    const status = titles.createDiv({ cls: "odd-activity-status" });
    if (plugin.loading) status.setText("Reading the history…");
    else if (plugin.error) {
      status.addClass("is-error");
      status.setText(plugin.error);
    } else status.setText("What the team did, newest first.");

    const actions = head.createDiv({ cls: "odd-activity-actions" });
    const fresh = plugin.items.filter((i) => i.isNew).length;
    const mark = actions.createEl("button", { text: fresh ? `Mark all as seen (${fresh} new)` : "All seen" });
    mark.disabled = fresh === 0;
    if (fresh) mark.addClass("mod-cta");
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
    for (const m of [...mentions].reverse()) this.renderMention(box, m, api.checkMention, api.openThread);
  }

  private renderMention(
    box: HTMLElement,
    m: OpenMentionInfo,
    check: (threadId: string, index: number, checked: boolean) => Promise<void>,
    open: (id: string) => void
  ) {
    const row = box.createDiv({ cls: "odd-activity-mention" });
    const who = personDisplay(this.app, { id: m.message.authorId, name: m.message.author });
    renderAvatar(row, who, 24).addClass("odd-activity-avatar");
    const body = row.createDiv({ cls: "odd-activity-body" });
    const line = body.createDiv({ cls: "odd-activity-line" });
    line.createSpan({ cls: "odd-activity-name", text: who.name });
    line.createSpan({ text: " mentioned you on " });
    this.fileLink(line, m.thread.path);
    const when = Date.parse(m.message.at);
    if (Number.isFinite(when)) {
      line.createSpan({
        cls: "odd-activity-time",
        text: `${dayLabel(when, Date.now())}, ${time(when)}`
      });
    }
    body.createDiv({ cls: "odd-activity-message", text: this.plain(m.message.text) });
    const buttons = row.createDiv({ cls: "odd-activity-mention-actions" });
    const openBtn = buttons.createEl("button", { text: "Open" });
    openBtn.onclick = () => open(m.thread.id);
    const done = buttons.createEl("button", { cls: "mod-cta" });
    setIcon(done.createSpan(), "check");
    done.createSpan({ text: "Mark as checked" });
    done.onclick = () => void check(m.thread.id, m.index, true);
  }

  // ------------------------------------------------------------ the feed

  private renderFeed(page: HTMLElement) {
    const { plugin } = this;
    const items = plugin.items.filter((i) => matchesFilter(i, this.filter));
    const feed = page.createDiv({ cls: "odd-activity-feed" });
    if (!items.length) {
      feed.createDiv({
        cls: "odd-activity-empty",
        text: plugin.loading ? "" : plugin.error ? "" : "Nothing here in this period."
      });
    }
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
      foot.createSpan({
        text: `Showing since ${new Date(plugin.history.start).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`
      });
    }
    const older = foot.createEl("button", { text: "Show older" });
    older.disabled = plugin.loading;
    older.onclick = () => void plugin.showOlder();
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
      renderAvatar(avatars, this.plugin.display(a), 24).addClass("odd-activity-avatar");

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
    body.createDiv({ cls: "odd-activity-summary", text: summarize(item.changes).join(" · ") });

    const open = this.expanded.has(item.key);
    const toggle = body.createEl("button", { cls: "odd-activity-toggle" });
    setIcon(toggle.createSpan(), open ? "chevron-down" : "chevron-right");
    toggle.createSpan({
      text: `${open ? "Hide" : "Show"} ${item.changes.length === 1 ? "the file" : `${item.changes.length} files`}`
    });
    toggle.onclick = () => {
      if (open) this.expanded.delete(item.key);
      else this.expanded.add(item.key);
      this.render();
    };
    if (!open) return;
    const list = body.createDiv({ cls: "odd-activity-files" });
    for (const c of item.changes) {
      const li = list.createDiv({ cls: "odd-activity-file" });
      li.createSpan({ cls: `odd-activity-file-status is-${c.status}`, text: STATUS_LABEL[c.status] });
      if (c.status === "D") li.createSpan({ cls: "odd-activity-file-gone", text: c.path });
      else this.fileLink(li, c.path, true);
      if (c.status === "R" && c.from) li.createSpan({ cls: "odd-activity-file-from", text: `was ${c.from}` });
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
      const open = body.createEl("button", { cls: "odd-activity-link-button", text: "Open Odd Manager" });
      open.onclick = () => this.openSettingsTab("odd-manager");
    }
    if (item.settings.length) {
      const line = body.createDiv({ cls: "odd-activity-summary" });
      setIcon(line.createSpan({ cls: "odd-activity-inline-icon" }), "settings");
      line.createSpan({ text: `changed shared settings: ${item.settings.join(", ")}` });
    }
  }

  private renderComment(body: HTMLElement, item: CommentItem) {
    const line = this.header(body, item.authors, time(item.at));
    const verb = line.createSpan({
      cls: "odd-activity-verb",
      text: item.startsThread ? "commented on " : "replied on "
    });
    line.insertBefore(verb, line.lastChild);
    this.fileLink(verb, item.path);
    if (item.resolved) line.insertBefore(createSpan({ cls: "odd-activity-tag", text: "resolved" }), line.lastChild);
    if (item.quote) body.createDiv({ cls: "odd-activity-quote", text: item.quote });
    const me = this.plugin.meId();
    const shown = item.messages.slice(-MAX_MESSAGES);
    if (shown.length < item.messages.length) {
      body.createDiv({ cls: "odd-activity-more", text: `${item.messages.length - shown.length} earlier…` });
    }
    for (const m of shown) {
      const msg = body.createDiv({ cls: "odd-activity-message" });
      msg.toggleClass("is-new", m.isNew);
      msg.toggleClass("mentions-me", me !== null && mentionIds(m.text).includes(me));
      if (item.authors.length > 1) msg.createSpan({ cls: "odd-activity-name", text: `${this.names([m.author])}: ` });
      msg.appendText(this.plain(m.text));
    }
    const open = body.createEl("button", { cls: "odd-activity-link-button", text: "Open the conversation" });
    open.onclick = () => {
      void this.plugin.markItemSeen(item);
      commentsApi(this.app)?.openThread(item.threadId);
    };
  }

  // ------------------------------------------------------------ helpers

  private plain(text: string): string {
    return mentionsAsNames(text, (id) => personDisplay(this.app, { id }).name);
  }

  /** A clickable file name; opens in a new tab (this one stays). */
  private fileLink(parent: HTMLElement, path: string, full = false) {
    const file = this.app.vault.getFileByPath(path);
    const label = full ? path : displayName(path);
    if (!file) {
      parent.createSpan({
        cls: "odd-activity-file-gone",
        text: label,
        attr: { "aria-label": "Not in the vault any more" }
      });
      return;
    }
    const a = parent.createEl("a", { cls: "odd-activity-file-link", text: label, href: "#" });
    if (!full && folderOf(path)) a.setAttr("aria-label", path);
    a.onclick = (e) => {
      e.preventDefault();
      void this.app.workspace.getLeaf("tab").openFile(file);
    };
  }

  private openSettingsTab(id: string) {
    const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    if (!setting) return;
    setting.open();
    setting.openTabById(id);
  }
}
