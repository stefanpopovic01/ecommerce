import { useEffect, useRef, useState } from "react";

type Step = -1 | 1;
type Target = { id: string; step: Step };

/**
 * Keeps focus on a ↑/↓ button after its row moves. The row is re-placed in the page, which
 * takes focus off the button; once the new order shows, focus goes back to it, or to the
 * other arrow if this one is now disabled (the row reached the top or bottom).
 * The buttons carry data-move="<id>:<step>". Call movedTo(id, step) after a move succeeds;
 * `data` is what the list shows, so the effect runs again once it has changed.
 */
export function useMoveFocus(data: unknown) {
  const [target, setTarget] = useState<Target | null>(null);
  // The target already focused: a later change to the list (an edit, a removal) mustn't
  // pull focus back to it.
  const handled = useRef<Target | null>(null);

  useEffect(() => {
    if (!target || handled.current === target) return;
    const button = document.querySelector<HTMLButtonElement>(`[data-move="${target.id}:${target.step}"]`);
    const other = document.querySelector<HTMLButtonElement>(`[data-move="${target.id}:${-target.step}"]`);
    const next = button && !button.disabled ? button : other;
    if (!next) return; // not on the page yet: try again when the list changes
    next.focus();
    handled.current = target;
  }, [target, data]);

  return (id: string, step: Step) => setTarget({ id, step });
}
