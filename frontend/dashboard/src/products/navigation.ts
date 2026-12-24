/**
 * A text the previous page left in the history entry (navigate(path, { state })), or "".
 * State is whatever was put there, or nothing after a typed address, so it's checked.
 */
export function stateText(state: unknown, key: string): string {
  if (typeof state !== "object" || state === null) return "";
  const value = (state as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}
