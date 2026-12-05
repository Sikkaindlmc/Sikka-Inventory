export function downloadCSV(filename: string, rows: (string | number)[][]) {
  if (typeof document === "undefined") throw new Error("Report export is only available in a browser.");
  const content = rows.map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob(["\ufeff" + content], { type: "text/csv;charset=utf-8;" }));
  link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}
