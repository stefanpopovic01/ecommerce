import { ImageResponse } from "next/og";

// The icon an iPhone or iPad uses when the shop is added to the home screen. Apple doesn't
// allow transparency there, so the logo's rose drop sits on the shop's plum. Generated once,
// at build time, from this code: no image file to keep in sync with the logo.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#2b1b24" }}>
        <svg width="84" height="118" viewBox="0 0 20 28">
          <path d="M10 1.5C10 1.5 2 11.6 2 18a8 8 0 0 0 16 0C18 11.6 10 1.5 10 1.5Z" fill="#e08a97" />
          <path d="M6.2 17.5a4 4 0 0 0 2.6 4.4" fill="none" stroke="#2b1b24" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </div>
    ),
    size,
  );
}
