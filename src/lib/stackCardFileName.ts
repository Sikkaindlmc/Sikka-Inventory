function safeFilePart(value: string) {
  return value.trim().replace(/[^A-Za-z0-9._-]+/g, "_");
}

export function stackCardFileName(plantCode: string, binNo: string, materialCode: string, date = new Date()) {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `StackCard_${safeFilePart(plantCode)}_${safeFilePart(binNo)}_${safeFilePart(materialCode)}_${day}-${month}-${year}.pdf`;
}
