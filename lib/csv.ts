/** Saves rows as a CSV file that a spreadsheet opens safely. */
export function downloadCsv(name: string, heads: string[], rows: string[][]): void {
  const url = URL.createObjectURL(new Blob([toCsv([heads, ...rows])], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

function cell(v: string): string {
  // A spreadsheet runs a cell that starts like this as a formula, and people
  // type the reasons that end up here.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
