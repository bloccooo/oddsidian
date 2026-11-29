// Comment markers in reading view (and canvas text cards, which render the same way).
import { createBadge, type MarkerHost } from "./editor";
import { ID_PATTERN } from "./thread";

const SKIP = new Set(["CODE", "PRE", "SCRIPT", "STYLE", "TEXTAREA"]);

/** Replaces `[💬id]` in the rendered text with badges. */
export function renderMarkers(el: HTMLElement, host: MarkerHost) {
  if (!el.textContent?.includes("[💬")) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      for (let p = node.parentElement; p && p !== el; p = p.parentElement) {
        if (SKIP.has(p.tagName) || p.classList.contains("odd-comment-badge")) return NodeFilter.FILTER_REJECT;
      }
      return node.nodeValue?.includes("[💬") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);

  const re = new RegExp(` ?\\[💬(${ID_PATTERN})\\]`, "g");
  for (const node of nodes) {
    const text = node.nodeValue ?? "";
    const frag = document.createDocumentFragment();
    let last = 0;
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m.index > last) frag.append(text.slice(last, m.index));
      if (m[0].startsWith(" ")) frag.append(" ");
      frag.append(createBadge(host, m[1]!));
      last = m.index + m[0].length;
    }
    if (last === 0) continue;
    if (last < text.length) frag.append(text.slice(last));
    node.replaceWith(frag);
  }
}

/** Re-renders badges already on screen (counts change, threads arrive after a sync). */
export function refreshRenderedBadges(host: MarkerHost) {
  for (const old of Array.from(document.querySelectorAll<HTMLElement>(".odd-comment-badge[data-comment]"))) {
    if (old.closest(".cm-content")) continue; // the editor redraws its own
    const id = old.dataset.comment;
    if (id) old.replaceWith(createBadge(host, id));
  }
}
