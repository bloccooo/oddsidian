// What Odd Comments offers other plugins (Odd Activity). Import from "@oddsidian/shared/comments".
// Mention helpers live here too, so both sides read `<@person-id>` the same way.
// No runtime Obsidian import: Odd Comments' pure, tested code uses the mention helpers.
import type { App } from "obsidian";

/** `<@ada-k3f9>`: a mention of an Odd Identity profile inside a comment's text. */
export const MENTION_RE = /<@([a-z0-9][a-z0-9-]{0,39})>/g;

export function mentionToken(personId: string): string {
  return `<@${personId}>`;
}

/** Profile ids mentioned in a text, in order, without repeats. */
export function mentionIds(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(MENTION_RE), (m) => m[1]!))];
}

/** The text with mentions written back as `@Name`, for tooltips and previews. */
export function mentionsAsNames(text: string, nameOf: (id: string) => string): string {
  return text.replace(MENTION_RE, (_, id: string) => `@${nameOf(id)}`);
}

export interface CommentMessageInfo {
  /** Name as written. */
  author: string;
  /** Odd Identity profile id, when the author had one. */
  authorId?: string;
  /** ISO date. */
  at: string;
  text: string;
  mentions?: string[];
  checkedBy?: string[];
}

export interface CommentThreadInfo {
  id: string;
  /** Vault path of the file it's about. */
  path: string;
  quote?: string;
  created: string;
  resolved?: { by: string; byId?: string; at: string };
  messages: CommentMessageInfo[];
}

export interface OpenMentionInfo {
  thread: CommentThreadInfo;
  /** Index of the message in `thread.messages`. */
  index: number;
  message: CommentMessageInfo;
}

export interface CommentsApi {
  /** Every thread, open and resolved (resolved ones are deleted a month after resolving). */
  threads(): CommentThreadInfo[];
  /** Mentions of this device's person still waiting for their ✓, oldest first. */
  myOpenMentions(): OpenMentionInfo[];
  checkMention(threadId: string, index: number, checked: boolean): Promise<void>;
  /** Opens the Comments panel on that thread. */
  openThread(id: string): void;
  /**
   * Opens the thread's file (in a new tab, unless a tab already shows it), shows the commented
   * spot, and the Comments panel on that thread. Odd Comments 0.2.2+.
   */
  showThread?(id: string): void;
}

/** Public method Odd Comments calls on every plugin when threads change. */
export const COMMENTS_CHANGED = "commentsChanged";
/** Public method Odd Comments calls on every plugin with a thread id when that thread is shown. */
export const COMMENT_THREAD_OPENED = "oddCommentThreadOpened";

/** Odd Comments' API, or null when it isn't installed/enabled. */
export function commentsApi(app: App): CommentsApi | null {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins ?? {};
  for (const plugin of Object.values(plugins)) {
    const fn = (plugin as Record<string, unknown> | null)?.oddComments;
    if (typeof fn === "function") return (fn as () => CommentsApi).call(plugin);
  }
  return null;
}
