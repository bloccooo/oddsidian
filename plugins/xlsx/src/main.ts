import { Plugin } from "obsidian";
import { XLSX_EXTENSIONS, XLSX_VIEW_TYPE, XlsxView } from "./view";

export default class XlsxPlugin extends Plugin {
  override async onload() {
    this.registerView(XLSX_VIEW_TYPE, (leaf) => new XlsxView(leaf));
    for (const ext of XLSX_EXTENSIONS) {
      try {
        this.registerExtensions([ext], XLSX_VIEW_TYPE);
      } catch {
        console.warn(`[odd-xlsx] .${ext} is already handled by another plugin; skipping.`);
      }
    }
  }
}
