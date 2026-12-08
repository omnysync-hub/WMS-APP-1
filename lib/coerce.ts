/**
 * Scalar coercion for values that cross the API boundary (hardening A6).
 *
 * Several render paths called string/number methods directly on fields
 * typed as non-nullable in the app but not guaranteed by the ERP payload
 * at runtime — a JSON number where a string was expected (odometer,
 * status, note) crashed the render with "x.toLowerCase is not a
 * function". Coerce at the choke points (parsers and services) instead
 * of scattering optional chaining across screens.
 */
export function asStr(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return String(value);
}

export function asNum(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}
