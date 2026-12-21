const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the UTC Date corresponding to 00:00:00 IST for the given instant.
 */
export function startOfIstDay(date: Date = new Date()): Date {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const utcMidnight = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    0,
    0,
    0,
    0,
  );
  return new Date(utcMidnight - IST_OFFSET_MS);
}

/**
 * Returns YYYY-MM-DD in IST for a given Date.
 */
export function formatIstDateInput(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Returns YYYY-MM-DDTHH:mm in IST for `<input type="datetime-local">`.
 */
export function formatIstDateTimeLocal(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return shifted.toISOString().slice(0, 16);
}
