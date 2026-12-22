/**
 * Messages between the shop's open tabs, so they don't show an old cart or an old login.
 * BroadcastChannel delivers to every other tab of the same site (never back to the
 * sender). A tab that hears "something changed" loads it again from the API: the message
 * says what changed, never the data itself, so the API stays the only source of truth.
 * Browsers without it (very old ones) just keep the old behaviour: each tab on its own.
 */
export type TabMessage = "cart-changed" | "account-changed";

let channel: BroadcastChannel | null = null;

function shopChannel() {
  if (typeof BroadcastChannel === "undefined") return null;
  channel ??= new BroadcastChannel("shop");
  return channel;
}

export function tellOtherTabs(message: TabMessage) {
  shopChannel()?.postMessage(message);
}

/** Calls listener with every message other tabs send; returns the function that stops listening. */
export function listenToOtherTabs(listener: (message: TabMessage) => void) {
  const current = shopChannel();
  if (!current) return () => {};
  const handle = (event: MessageEvent<TabMessage>) => listener(event.data);
  current.addEventListener("message", handle);
  return () => current.removeEventListener("message", handle);
}
