// Runs a CodeMirror "legacy mode" over text, line by line, and returns styled ranges.
// Self-contained on purpose: it doesn't depend on the CodeMirror language/highlight
// packages Obsidian ships (whose versions we don't control). No Obsidian imports (tested).
import { type StreamParser, StringStream } from "@codemirror/streamparser";

export interface Token {
  /** Offsets within the line. */
  from: number;
  to: number;
  /** Space-separated token types, e.g. "keyword" or "string property". */
  style: string;
}

type AnyParser = StreamParser<unknown>;

function copyState(parser: AnyParser, state: unknown): unknown {
  if (parser.copyState) return parser.copyState(state);
  if (typeof state !== "object" || state === null) return state;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(state)) out[k] = Array.isArray(v) ? v.slice() : v;
  return out;
}

/** Tokens of one line; advances `state` to the start of the next line. */
export function tokenizeLine(parser: AnyParser, text: string, state: unknown, tabSize = 4, unit = 2): Token[] {
  const out: Token[] = [];
  if (text === "") {
    parser.blankLine?.(state, unit);
    return out;
  }
  const stream = new StringStream(text, tabSize, unit);
  while (!stream.eol()) {
    stream.start = stream.pos;
    let style: string | null = null;
    // Zero-length tokens are allowed if they change the state; guard against loops.
    for (let i = 0; i < 10 && stream.pos === stream.start; i++) style = parser.token(stream, state);
    if (stream.pos === stream.start) {
      stream.pos++;
      style = null;
    }
    if (!style) continue;
    const last = out[out.length - 1];
    if (last && last.to === stream.start && last.style === style) last.to = stream.pos;
    else out.push({ from: stream.start, to: stream.pos, style });
  }
  return out;
}

const STEP = 20;

/**
 * Tokenizes a document lazily, remembering the parser state every few lines so scrolling
 * and typing only re-tokenize what's needed.
 */
export class DocTokenizer {
  /** states[k] = parser state before line k * STEP (0-based). */
  private states: unknown[] = [];

  constructor(
    private readonly parser: AnyParser,
    private readonly tabSize = 4,
    private readonly unit = 2
  ) {}

  /** The text changed at `line` (0-based): states after it are stale. */
  invalidateFrom(line: number) {
    this.states.length = Math.min(this.states.length, Math.floor(Math.max(0, line) / STEP) + 1);
  }

  /** Tokens for lines `from`..`to` (0-based, inclusive). */
  lines(getLine: (i: number) => string, from: number, to: number): { line: number; tokens: Token[] }[] {
    if (this.states.length === 0) this.states.push(this.parser.startState?.(this.unit) ?? {});
    const k = Math.min(Math.floor(from / STEP), this.states.length - 1);
    let state = copyState(this.parser, this.states[k]);
    const out: { line: number; tokens: Token[] }[] = [];
    for (let i = k * STEP; i <= to; i++) {
      if (i % STEP === 0 && i / STEP >= this.states.length) this.states.push(copyState(this.parser, state));
      const tokens = tokenizeLine(this.parser, getLine(i), state, this.tabSize, this.unit);
      if (i >= from) out.push({ line: i, tokens });
    }
    return out;
  }
}

/** CSS classes for a token style: "variableName.special string" → "odd-tok-variableName odd-tok-string". */
export function tokenClasses(style: string): string {
  return style
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `odd-tok-${(w.split(".")[0] ?? w).replace(/[^\w-]/g, "")}`)
    .join(" ");
}
