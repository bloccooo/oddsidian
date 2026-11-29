import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { c, cpp, csharp, java, kotlin, shader } from "@codemirror/legacy-modes/mode/clike";
import { css, sCSS } from "@codemirror/legacy-modes/mode/css";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { go } from "@codemirror/legacy-modes/mode/go";
import { javascript, json, typescript } from "@codemirror/legacy-modes/mode/javascript";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { python } from "@codemirror/legacy-modes/mode/python";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { html, xml } from "@codemirror/legacy-modes/mode/xml";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import type { LanguageId } from "./languages";

// Simple "legacy" CodeMirror modes: plain colouring, no parsing or language servers.
const PARSERS: Record<LanguageId, StreamParser<unknown>> = {
  javascript,
  typescript,
  json,
  python,
  c,
  cpp,
  csharp,
  java,
  kotlin,
  shader,
  rust,
  go,
  lua,
  ruby,
  shell,
  powershell: powerShell,
  yaml,
  toml,
  ini: properties,
  xml,
  html,
  css,
  scss: sCSS,
  sql: standardSQL,
  diff,
  dockerfile: dockerFile
} as Record<LanguageId, StreamParser<unknown>>;

const cache = new Map<LanguageId, StreamLanguage<unknown>>();

export function streamLanguage(id: LanguageId): StreamLanguage<unknown> {
  let lang = cache.get(id);
  if (!lang) {
    lang = StreamLanguage.define(PARSERS[id]);
    cache.set(id, lang);
  }
  return lang;
}
