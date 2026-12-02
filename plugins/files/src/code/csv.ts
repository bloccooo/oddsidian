import type { StreamParser } from "@codemirror/streamparser";

interface CsvState {
  col: number;
  /** Inside a quoted value that continues on the next line. */
  quoted: boolean;
}

/** Colours each column differently ("rainbow CSV"), so columns are easy to follow in text mode. */
function makeCsv(separators: RegExp, plain: RegExp): StreamParser<CsvState> {
  return {
    name: "csv",
    startState: () => ({ col: 0, quoted: false }),
    token(stream, state) {
      if (stream.sol() && !state.quoted) state.col = 0;
      if (state.quoted || stream.peek() === '"') {
        if (!state.quoted) stream.next();
        state.quoted = true;
        while (!stream.eol()) {
          const ch = stream.next();
          if (ch === '"') {
            if (stream.peek() === '"') stream.next();
            else {
              state.quoted = false;
              break;
            }
          }
        }
        return `string column${state.col % 6}`;
      }
      if (stream.eat(separators)) {
        state.col++;
        return "separator";
      }
      stream.match(plain);
      return `column${state.col % 6}`;
    }
  };
}

export const csv = makeCsv(/[,;]/, /^[^,;"]+/);
export const tsv = makeCsv(/\t/, /^[^\t"]+/);
