/**
 * TanStack Query: loads, caches and refreshes what the panel shows. Every list and page
 * asks through it, so "loading", "error" and "refresh" work the same everywhere.
 */
import { QueryClient } from "@tanstack/react-query";

/**
 * The API answered, but not with data: the status says why (403, 404, 500…). Order actions
 * also send a code ({"code": "reason_required", ...}) that tells two 400s apart.
 */
export class ApiError extends Error {
  status: number;
  code: string;
  /** The answer as sent: for a 400, which fields were wrong ({"phone": [...]}). */
  body: unknown;

  constructor(status: number, body?: unknown) {
    super(`The API answered ${status}.`);
    this.status = status;
    this.body = body;
    this.code =
      typeof body === "object" && body !== null && "code" in body && typeof body.code === "string" ? body.code : "";
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Data younger than 10 seconds is shown without asking again (switching back and
      // forth between pages); older data is shown at once and refreshed behind it.
      staleTime: 10_000,
      // A 4xx won't change by asking again (no permission, not found): show it at once.
      // A 5xx or a dropped connection gets two more tries.
      retry: (failureCount, error) => !(error instanceof ApiError && error.status < 500) && failureCount < 2,
    },
  },
});
