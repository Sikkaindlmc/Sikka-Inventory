export function printReport() {
  if (typeof window === "undefined") throw new Error("PDF printing is only available in a browser.");
  window.print();
}
