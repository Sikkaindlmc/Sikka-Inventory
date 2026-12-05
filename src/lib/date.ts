export function endOfLocalDay(value: Date, timezoneOffsetMinutes = 0) {
  const end = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 23, 59, 59, 999));
  end.setUTCMinutes(end.getUTCMinutes() + timezoneOffsetMinutes);
  return end;
}
