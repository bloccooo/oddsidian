// A small palette button on rendered callouts (live preview and reading view): pick the callout's
// colour and icon. Written into the callout's first line: "> [!note|red rocket] Title".
import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type App, type MarkdownPostProcessorContext, Notice, TFile, setIcon } from "obsidian";
import { CALLOUT_ICONS, isCalloutHeader, parseCalloutMeta, setCalloutStyle } from "./callouts";
import type { Color } from "./colors";
import { colorItems, openPopover, swatchRow } from "./popover";

type StyleChange = { color?: Color | null; icon?: string | null };

/** Reading-view sections we rendered, to find the source lines of a callout. */
const sections = new WeakMap<HTMLElement, MarkdownPostProcessorContext>();

function calloutsIn(root: HTMLElement): HTMLElement[] {
  const list = Array.from(root.querySelectorAll<HTMLElement>(".callout"));
  return root.matches(".callout") ? [root, ...list] : list;
}

/** The colour as a value for Obsidian's --callout-color (a full CSS colour, like "#086ddd"). */
const colorVar = (color: Color) => (color === "grey" ? "rgb(var(--mono-rgb-100))" : `var(--color-${color})`);

/** Icon elements we watch: Obsidian may put the type's icon back after we swapped it. */
const watchedIcons = new WeakSet<HTMLElement>();

/** Shows the metadata icon in `iconEl` unless it's already there. */
function applyIcon(callout: HTMLElement, iconEl: HTMLElement) {
  const { icon } = parseCalloutMeta(callout.dataset.calloutMetadata);
  if (!icon || iconEl.querySelector(`:scope > svg[data-odd-icon="${icon}"]`)) return;
  setIcon(iconEl, icon);
  iconEl.querySelector("svg")?.setAttribute("data-odd-icon", icon);
}

/** Applies the metadata colour and icon and adds the style button to every callout under `root`. */
export function decorateCallouts(app: App, root: HTMLElement) {
  for (const callout of calloutsIn(root)) {
    const title = callout.querySelector<HTMLElement>(":scope > .callout-title");
    if (!title) continue;
    const { color, icon } = parseCalloutMeta(callout.dataset.calloutMetadata);
    // Set inline so it wins over the callout type's colour, whatever the theme's selectors.
    if (color) callout.style.setProperty("--callout-color", colorVar(color));
    else callout.style.removeProperty("--callout-color");
    if (icon) callout.style.setProperty("--callout-icon", `lucide-${icon}`);
    else callout.style.removeProperty("--callout-icon");
    const iconEl = title.querySelector<HTMLElement>(":scope > .callout-icon");
    if (iconEl) {
      applyIcon(callout, iconEl);
      if (!watchedIcons.has(iconEl)) {
        watchedIcons.add(iconEl);
        new MutationObserver(() => applyIcon(callout, iconEl)).observe(iconEl, { childList: true });
      }
    }
    if (callout.querySelector(":scope > .odd-callout-style")) continue;
    const button = callout.createDiv({
      cls: "clickable-icon odd-callout-style",
      attr: { "aria-label": "Callout colour and icon", "data-tooltip-position": "top" }
    });
    setIcon(button, "palette");
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    button.addEventListener("mousedown", stop);
    button.addEventListener("pointerdown", (e) => e.stopPropagation());
    button.addEventListener("click", (e) => {
      stop(e);
      openPicker(app, callout, button);
    });
  }
}

function openPicker(app: App, callout: HTMLElement, button: HTMLElement) {
  const current = parseCalloutMeta(callout.dataset.calloutMetadata);
  openPopover(button, (el, close) => {
    const pick = (change: StyleChange) => {
      close();
      writeStyle(app, callout, change).catch((e) => {
        console.error("[odd-edits] changing the callout failed", e);
        new Notice("Couldn't change this callout. Try again.");
      });
    };
    swatchRow(el, "Colour", [
      {
        cls: "odd-callout-swatch-default",
        label: "Default",
        icon: "rotate-ccw",
        active: !current.color,
        onClick: () => pick({ color: null })
      },
      ...colorItems(
        (c) => `odd-callout-swatch odd-callout-swatch-${c}`,
        (color) => pick({ color }),
        current.color
      )
    ]);
    swatchRow(el, "Icon", [
      {
        cls: "odd-callout-icon-default",
        label: "Default",
        icon: "rotate-ccw",
        active: !current.icon,
        onClick: () => pick({ icon: null })
      },
      ...CALLOUT_ICONS.map((icon) => ({
        cls: "odd-callout-icon-choice",
        label: icon.replace(/-/g, " "),
        icon,
        active: current.icon === icon,
        onClick: () => pick({ icon })
      }))
    ]);
  });
}

/** Index of the callout's header among the headers of the block starting at `lines[0]`. */
function headerIndex(root: HTMLElement, callout: HTMLElement): number {
  return calloutsIn(root).indexOf(callout);
}

/** The line indexes (into `lines`, from `start`) of callout headers in the quote block there. */
function headerLines(lines: string[], start: number, end = lines.length - 1): number[] {
  const out: number[] = [];
  let i = start;
  while (i <= end && i < lines.length && !lines[i]!.trimStart().startsWith(">")) i++;
  for (; i <= end && i < lines.length && lines[i]!.trimStart().startsWith(">"); i++) {
    if (isCalloutHeader(lines[i]!)) out.push(i);
  }
  return out;
}

async function writeStyle(app: App, callout: HTMLElement, change: StyleChange) {
  // Live preview: the callout is a widget inside the editor.
  // findFromDOM only accepts the editor's own element, not something inside it.
  const editorEl = callout.closest<HTMLElement>(".cm-editor");
  const view = editorEl ? EditorView.findFromDOM(editorEl) : null;
  if (view) {
    const root = callout.closest<HTMLElement>(".cm-embed-block") ?? callout;
    const start = view.state.doc.lineAt(view.posAtDOM(root));
    const lines: string[] = [];
    for (let n = start.number; n <= view.state.doc.lines; n++) lines.push(view.state.doc.line(n).text);
    const target = headerLines(lines, 0)[headerIndex(root, callout)];
    if (target === undefined)
      return new Notice("Couldn't find this callout in the note. Close and reopen the note, then try again.");
    const line = view.state.doc.line(start.number + target);
    view.dispatch({ changes: { from: line.from, to: line.to, insert: setCalloutStyle(line.text, change) } });
    return;
  }
  // Reading view: the section's lines in the file.
  let section: HTMLElement | null = callout;
  while (section && !sections.has(section)) section = section.parentElement;
  const ctx = section ? sections.get(section) : undefined;
  const info = section && ctx?.getSectionInfo(section);
  const file = ctx ? app.vault.getAbstractFileByPath(ctx.sourcePath) : null;
  if (!section || !info || !(file instanceof TFile)) return new Notice("Open the note to change this callout.");
  const n = headerIndex(section, callout);
  let found = true;
  await app.vault.process(file, (text) => {
    const lines = text.split("\n");
    const target = headerLines(lines, info.lineStart, info.lineEnd)[n];
    if (target === undefined) {
      found = false; // the note changed since it was shown
      return text;
    }
    lines[target] = setCalloutStyle(lines[target]!, change);
    return lines.join("\n");
  });
  if (!found) new Notice("The note changed in the meantime. Try again.");
}

export function calloutPostProcessor(app: App) {
  return (el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    if (!el.querySelector(".callout")) return;
    sections.set(el, ctx);
    decorateCallouts(app, el);
  };
}

/**
 * Live preview renders callouts as widgets, sometimes a moment after the edit that caused them;
 * decorate whenever new elements show up in the editor.
 */
export function calloutEditorExtension(app: App): Extension {
  return ViewPlugin.fromClass(
    class {
      private frame = 0;
      private readonly observer: MutationObserver;
      constructor(private readonly view: EditorView) {
        this.observer = new MutationObserver(() => this.schedule());
        this.observer.observe(view.contentDOM, { childList: true, subtree: true });
        this.schedule();
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged || u.geometryChanged) this.schedule();
      }
      private schedule() {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => decorateCallouts(app, this.view.contentDOM));
      }
      destroy() {
        this.observer.disconnect();
        cancelAnimationFrame(this.frame);
      }
    }
  );
}
