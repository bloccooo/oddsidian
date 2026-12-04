// SheetJS, run the first time a spreadsheet is shown (see src/lazy-libs.d.ts).
import xlsx from "lazy:xlsx";
import { startLibrary } from "../problems";

export const sheetLib = () => startLibrary(xlsx, "spreadsheet viewer");
