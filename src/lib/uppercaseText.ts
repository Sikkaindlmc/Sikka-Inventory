export function uppercaseTextKeepingSelection(value: string, start: number | null, end: number | null) {
  return {
    value: value.toUpperCase(),
    start: start === null ? null : value.slice(0, start).toUpperCase().length,
    end: end === null ? null : value.slice(0, end).toUpperCase().length
  };
}

export function isUppercaseTextExempt(identity: string, inputMode = "", uppercaseMode = "") {
  return uppercaseMode.toLowerCase() === "off" ||
    inputMode === "search" ||
    /\b(username|login[\s_-]*id|email|password|url|search)\b/i.test(identity);
}
