function safeFilePart(value: string) {
  return value.trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "");
}

export function stackCardFileName(plantCode: string, binNo: string) {
  return `StackCard_${safeFilePart(plantCode).replace(/\s+/g, "_")}_${safeFilePart(binNo).replace(/\s+/g, "_")}.pdf`;
}
