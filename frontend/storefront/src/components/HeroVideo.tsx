"use client";

import { useEffect, useRef, useState } from "react";

import styles from "./HomeHero.module.css";

type Props = {
  desktopSrc: string;
  mobileSrc: string;
  poster: string;
  mobilePoster: string;
};

// Below this width the tall, lighter phone version is used.
const PHONE = "(max-width: 48rem)";

/**
 * The background video and its pause button.
 *
 * The video isn't set to autoplay in the HTML. Instead, once the page runs, this
 * component starts it, unless the visitor's system asks for reduced motion. Those
 * visitors see the still poster and never download the video. Without JavaScript,
 * everyone sees the poster.
 *
 * The pause button is required for accessibility: moving content that starts by itself
 * and lasts more than five seconds must be stoppable (WCAG 2.2.2).
 */
export function HeroVideo({ desktopSrc, mobileSrc, poster, mobilePoster }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  // The pause button appears once the video has actually started. Visitors who asked
  // for reduced motion, or whose browser blocked playing, never get a useless button.
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Browsers only allow playing without a click when the video is muted.
    element.muted = true;
    element.play().catch(() => {
      // Blocked (some battery savers do this): the poster stays, nothing breaks.
    });
  }, []);

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    if (element.paused) element.play().catch(() => {});
    else element.pause();
  };

  return (
    <>
      {/* Decorative, so hidden from screen readers. */}
      <video
        ref={video}
        className={styles.video}
        muted
        loop
        playsInline
        preload="none"
        aria-hidden="true"
        onPlay={() => {
          setPlaying(true);
          setStarted(true);
        }}
        onPause={() => setPlaying(false)}
      >
        {/* The browser takes the first source whose media query matches. */}
        <source src={mobileSrc} type="video/mp4" media={PHONE} />
        <source src={desktopSrc} type="video/mp4" />
      </video>

      {/* The still frame, covering the video until it plays, then fading out. A <picture>
          rather than the video's poster attribute, because a picture can pick the tall
          frame on phones and be loaded first (it's the first thing visitors see). */}
      <picture className={styles.poster} data-hidden={playing || undefined}>
        <source srcSet={mobilePoster} media={PHONE} />
        {/* A plain <img>, not next/image: Cloudinary already sizes and compresses it.
            alt="" marks it as decorative. */}
        <img src={poster} alt="" fetchPriority="high" />
      </picture>

      {started && (
        <button type="button" className={styles.toggle} onClick={toggle} aria-pressed={!playing}>
          <span className="visually-hidden">{playing ? "Pauziraj video" : "Pusti video"}</span>
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            {playing ? (
              <path d="M5 3h2v10H5zM9 3h2v10H9z" fill="currentColor" />
            ) : (
              <path d="M5 3l8 5-8 5z" fill="currentColor" />
            )}
          </svg>
        </button>
      )}
    </>
  );
}
