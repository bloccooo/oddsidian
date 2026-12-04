// Small UI pieces shared by the viewers: problem messages, the "big file" question, waiting a frame.
import { openWithDefaultApp } from "@oddsidian/shared/obsidian";
import { type App, ButtonComponent, type TFile } from "obsidian";
import { formatBytes } from "./info/format";
import type { Problem } from "./problems";

export interface ProblemAction {
  text: string;
  onClick: () => void;
  cta?: boolean;
}

/** A centred message with an optional technical line and buttons. */
export function renderProblem(parent: HTMLElement, problem: Problem, actions: ProblemAction[] = []): HTMLElement {
  const box = parent.createDiv({ cls: "odd-files-problem" });
  box.createDiv({ cls: "odd-files-problem-text", text: problem.text });
  if (problem.detail) box.createDiv({ cls: "odd-files-problem-detail", text: problem.detail });
  if (actions.length) {
    const buttons = box.createDiv({ cls: "odd-files-problem-buttons" });
    for (const a of actions) {
      const b = new ButtonComponent(buttons).setButtonText(a.text).onClick(a.onClick);
      if (a.cta) b.setCta();
    }
  }
  return box;
}

/** "Open in its own app" (Excel, Blender…), for files we can't or shouldn't show here. */
export function openElsewhere(app: App, file: TFile): ProblemAction {
  return { text: "Open in its own app", onClick: () => openWithDefaultApp(app, file.path) };
}

/** Asks before opening a big file that would freeze Obsidian for a while. */
export function askBigFile(parent: HTMLElement, app: App, file: TFile, what: string, onOpen: () => void) {
  renderProblem(
    parent,
    {
      text: `This ${what} is big (${formatBytes(file.stat.size)}) and may take a while to open. Obsidian won't respond until it's done.`,
      detail: null
    },
    [{ text: "Open anyway", cta: true, onClick: onOpen }, openElsewhere(app, file)]
  );
}

/** Lets the window paint (e.g. a "Loading…" line) before heavy work that blocks it. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => window.setTimeout(resolve, 0)));
}
