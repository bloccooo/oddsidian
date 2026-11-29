# Odd Spreadsheet Preview (`odd-xlsx`)

Shows spreadsheets inside Obsidian as a read-only table: `.xlsx`, `.xlsm`, `.xls`, `.ods`,
`.csv` and `.tsv`.

- One tab per sheet at the bottom; hidden sheets are skipped.
- Text can be selected and copied like in a note. The **copy** button (top right) copies the
  whole sheet, ready to paste into a note or another spreadsheet.
- Merged cells and column widths are kept. Colours and fonts aren't shown.
- CSV values are shown exactly as written (`007` stays `007`). **Edit as text** opens the CSV
  in the code editor (needs Odd File Views).
- To edit an Excel file, double-click it in the file list (Odd Explorer) or right-click →
  _Open in default app_.
- Very big sheets show the first 5000 rows and 200 columns.

Uses [SheetJS](https://sheetjs.com) 0.20.3 (from its own CDN; the npm `xlsx` package is outdated).
