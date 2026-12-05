const binCodePattern = /^([A-Z]*)(\d+)$/i;
const maxBinCodeLength = 24;

export type ParsedBinCode = {
  value: string;
  prefix: string;
  sequence: number;
  suffixWidth: number;
};

export type ParsedBinRange = {
  from: string;
  to: string;
  prefix: string;
  fromSequence: number;
  toSequence: number;
  fromWidth: number;
};

export function parseBinCode(value: string): ParsedBinCode {
  const trimmed = value.trim();
  const match = binCodePattern.exec(trimmed);
  if (!match || trimmed.length > maxBinCodeLength) {
    throw new Error("BIN codes must contain an optional letter prefix followed by digits (for example A01).");
  }

  const sequence = Number(match[2]);
  if (!Number.isSafeInteger(sequence)) {
    throw new Error("The numeric part of a BIN code is too large.");
  }

  const prefix = match[1].toUpperCase();
  return {
    value: `${prefix}${match[2]}`,
    prefix,
    sequence,
    suffixWidth: match[2].length
  };
}

export function parseBinRange(from: string, to: string): ParsedBinRange {
  const start = parseBinCode(from);
  const end = parseBinCode(to);
  if (start.prefix !== end.prefix) {
    throw new Error("BIN Range From and BIN Range To must use the same letter prefix.");
  }
  if (start.sequence > end.sequence) {
    throw new Error("BIN Range From must be less than or equal to BIN Range To.");
  }

  return {
    from: start.value,
    to: end.value,
    prefix: start.prefix,
    fromSequence: start.sequence,
    toSequence: end.sequence,
    fromWidth: start.suffixWidth
  };
}

export function formatBinCode(prefix: string, sequence: number, width: number) {
  return `${prefix}${String(sequence).padStart(width, "0")}`;
}

export function enumerateBinRanges(ranges: readonly { from: string; to: string }[], maximum = 2000) {
  const parsed = ranges.map(range => parseBinRange(range.from, range.to));
  const total = parsed.reduce((count, range) => count + range.toSequence - range.fromSequence + 1, 0);
  if (total > maximum) return null;

  return parsed.flatMap(range => Array.from(
    { length: range.toSequence - range.fromSequence + 1 },
    (_, index) => formatBinCode(range.prefix, range.fromSequence + index, range.fromWidth)
  ));
}
