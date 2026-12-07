function safeFilePart(value: string) {
  return value.trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "");
}

export function stackCardFileName(binNo: string, materialCode: string, category: string) {
  return `${safeFilePart(binNo)}-${safeFilePart(materialCode)}-${safeFilePart(category)}.pdf`;
}
