import { useEffect } from "react";

/**
 * Closing the tab or reloading with unsaved changes asks first (the browser's own
 * question). Links inside the panel don't: that needs react-router's useBlocker, which
 * works only with a data router, and the panel uses the plain BrowserRouter.
 */
export function useWarnBeforeLeaving(when: boolean) {
  useEffect(() => {
    if (!when) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [when]);
}
