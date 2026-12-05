export function downloadCSV(filename: string, rows: (string | number)[][]) {
  if (typeof document === "undefined") throw new Error("Report export is only available in a browser.");
  const content = rows.map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob(["\ufeff" + content], { type: "text/csv;charset=utf-8;" }));
  link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;"
  })[character] || character);
}

export function createExcelWorkbook(rows: (string | number)[][]) {
  const xmlRows = rows.map(row =>
    `<Row>${row.map(value => {
      const isNumber = typeof value === "number" && Number.isFinite(value);
      const cellValue = isNumber ? String(value) : String(value ?? "");
      const type = isNumber ? "Number" : "String";
      return `<Cell><Data ss:Type="${type}" xml:space="preserve">${escapeXml(cellValue)}</Data></Cell>`;
    }).join("")}</Row>`
  ).join("");
  const workbook = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Stock Report"><Table>${xmlRows}</Table></Worksheet>
</Workbook>`;
  return new Blob(["\ufeff", workbook], { type: "application/vnd.ms-excel;charset=utf-8;" });
}
