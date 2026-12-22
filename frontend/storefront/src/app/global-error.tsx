"use client";

/**
 * The last fallback: when even the root layout fails (header, footer, fonts), error.tsx
 * can't help, because it's shown inside that layout. This replaces the whole page, so it
 * has its own <html> and plain inline styles, depending on nothing else in the shop.
 */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="sr">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeContent: "center", textAlign: "center", fontFamily: "system-ui, sans-serif", color: "#2b1b24", background: "#ffffff" }}>
        <h1 style={{ fontWeight: 400, fontSize: "2rem" }}>Stranicu trenutno ne možemo da prikažemo</h1>
        <p style={{ color: "#6e6468" }}>Pokušajte ponovo za koji trenutak.</p>
        <p>
          <button type="button" onClick={reset} style={{ padding: "0.9rem 1.6rem", border: 0, borderRadius: 999, background: "#2b1b24", color: "#ffffff", font: "inherit", cursor: "pointer" }}>
            Pokušajte ponovo
          </button>
        </p>
      </body>
    </html>
  );
}
