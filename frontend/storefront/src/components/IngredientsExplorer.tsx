"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import styles from "./IngredientsExplorer.module.css";
import skinDiagram from "./skin-diagram.svg";

export type Depth = "surface" | "epidermis" | "epidermis-dermis" | "dermis";

export type Ingredient = {
  name: string;
  job: string; // two or three words: "Barijera i pore"
  text: string;
  depth: Depth;
  when: string;
  product: { name: string; href: string; price: string; image: string | null } | null;
};

const LAYERS = ["Površina", "Epidermis", "Dermis"];

/**
 * Where each depth sits in the drawing (scripts/draw-skin.mjs: the front face is
 * x 20–500, y 110–460): which layer labels light up, and the glow's centre and size.
 */
const DEPTHS: Record<Depth, { layers: number[]; label: string; cy: number; rx: number; ry: number }> = {
  surface: { layers: [0], label: "Površina", cy: 121, rx: 220, ry: 12 },
  epidermis: { layers: [1], label: "Epidermis", cy: 185, rx: 200, ry: 40 },
  "epidermis-dermis": { layers: [1, 2], label: "Epidermis i dermis", cy: 262, rx: 190, ry: 48 },
  dermis: { layers: [2], label: "Dermis", cy: 345, rx: 210, ry: 56 },
};

const CENTER_X = 262; // where the drop falls

// Where each particle settles inside the glow: x and y from -1 to 1, the same every time.
let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const PARTICLES = Array.from({ length: 34 }, () => {
  const angle = rand() * Math.PI * 2;
  const distance = Math.sqrt(rand()); // sqrt spreads them evenly instead of crowding the centre
  return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, r: 1.4 + rand() * 1.8, light: rand() > 0.7 };
});

const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)"; // --ease in theme.css

/**
 * The ingredient list and the skin diagram. Choosing an ingredient shows its text and
 * product, and plays the one animation: a drop falls onto the skin, a dotted trail goes
 * down to the layer the ingredient reaches, and a glow with particles spreads there.
 * It also plays once when the diagram first scrolls into view.
 *
 * Without JavaScript, or with reduced motion, everything is simply shown in place.
 */
export function IngredientsExplorer({ ingredients }: { ingredients: Ingredient[] }) {
  const [current, setCurrent] = useState(0);
  const [seen, setSeen] = useState(false); // has the diagram scrolled into view yet
  const sliceRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);

  const ingredient = ingredients[current];
  const depth = DEPTHS[ingredient.depth];

  // Until the diagram is seen, keep the glow hidden so its first appearance can play.
  useEffect(() => {
    const slice = sliceRef.current;
    if (!slice || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    overlayRef.current?.classList.add(styles.waiting);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setSeen(true);
      },
      { threshold: 0.5 },
    );
    observer.observe(slice);
    return () => observer.disconnect();
  }, []);

  // Play the animation whenever the ingredient changes (once the diagram has been seen).
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!seen || !overlay || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animations = playDrop(overlay, depth.cy);
    // Only now show the glow: the animations above keep it hidden until its turn comes.
    overlay.classList.remove(styles.waiting);
    return () => animations.forEach((animation) => animation.cancel());
  }, [seen, current, depth.cy]);

  // Arrow keys move between the ingredients, as expected of a tab list.
  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (current + step + ingredients.length) % ingredients.length;
    setCurrent(next);
    document.getElementById(`ingredient-tab-${next}`)?.focus();
  }

  return (
    <div className={styles.layout}>
      <div className={styles.tabs} role="tablist" aria-label="Sastojci" onKeyDown={onKeyDown}>
        {ingredients.map((item, i) => (
          <button
            key={item.name}
            type="button"
            role="tab"
            id={`ingredient-tab-${i}`}
            aria-selected={i === current}
            aria-controls="ingredient-panel"
            tabIndex={i === current ? 0 : -1}
            className={styles.tab}
            onClick={() => setCurrent(i)}
          >
            <svg className={styles.tabDrop} viewBox="0 0 12 16" aria-hidden="true">
              <path d="M6 0 C 9 5, 12 8, 12 10.5 A 6 6 0 0 1 0 10.5 C 0 8, 3 5, 6 0 Z" fill="currentColor" />
            </svg>
            <span className={styles.tabName}>{item.name}</span>
            <span className={styles.tabJob}>{item.job}</span>
          </button>
        ))}
      </div>

      <div className={styles.panel} role="tabpanel" id="ingredient-panel" aria-labelledby={`ingredient-tab-${current}`}>
        <p className={styles.text}>{ingredient.text}</p>
        <dl className={styles.facts}>
          <div>
            <dt>Sloj</dt>
            <dd>{depth.label}</dd>
          </div>
          <div>
            <dt>Kada</dt>
            <dd>{ingredient.when}</dd>
          </div>
        </dl>

        {ingredient.product && (
          <Link href={ingredient.product.href} className={styles.product}>
            <span className={styles.productPhoto}>
              {ingredient.product.image && <Image src={ingredient.product.image} alt="" fill sizes="4rem" />}
            </span>
            <span>
              <span className={styles.productName}>{ingredient.product.name}</span>
              <span className={styles.productPrice}>{ingredient.product.price}</span>
            </span>
          </Link>
        )}
      </div>

      <figure className={styles.diagram}>
        <div ref={sliceRef} className={`${styles.slice} glint ${seen ? "glint-on" : ""}`}>
          {/* The drawing itself: a fixed file. alt="" because the description is on the overlay. */}
          <Image src={skinDiagram} alt="" unoptimized className={styles.drawing} />

          {/* The moving parts, in the drawing's coordinates. */}
          <svg
            ref={overlayRef}
            className={styles.overlay}
            viewBox="0 0 600 480"
            role="img"
            aria-label={`Presek kože u tri sloja: površina, epidermis i dermis. Izabrano: ${ingredient.name}, sloj: ${depth.label.toLowerCase()}.`}
          >
            <defs>
              <clipPath id="skin-front">
                <rect x="20" y="110" width="480" height="350" />
              </clipPath>
              <radialGradient id="skin-glow">
                <stop offset="0" stopColor="#a3364f" stopOpacity="0.32" />
                <stop offset="0.6" stopColor="#a3364f" stopOpacity="0.12" />
                <stop offset="1" stopColor="#a3364f" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="skin-drop" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#cf5d76" />
                <stop offset="1" stopColor="#a3364f" />
              </linearGradient>
            </defs>

            <g clipPath="url(#skin-front)">
              <ellipse data-part="glow" cx={CENTER_X} cy={depth.cy} rx={depth.rx} ry={depth.ry} fill="url(#skin-glow)" />
              <line
                data-part="trail"
                x1={CENTER_X}
                x2={CENTER_X}
                y1="110"
                y2={depth.cy}
                stroke="#a3364f"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeDasharray="0.1 6"
                strokeOpacity="0.7"
              />
              {PARTICLES.map((particle, i) => (
                <circle
                  key={i}
                  data-part="particle"
                  // How far the particle travels from the centre when it drifts out.
                  data-dx={(particle.x * depth.rx * 0.85).toFixed(1)}
                  data-dy={(particle.y * depth.ry * 0.75).toFixed(1)}
                  cx={(CENTER_X + particle.x * depth.rx * 0.85).toFixed(1)}
                  cy={(depth.cy + particle.y * depth.ry * 0.75).toFixed(1)}
                  r={particle.r.toFixed(1)}
                  fill={particle.light ? "#fff" : "#a3364f"}
                  fillOpacity={particle.light ? 0.9 : 0.75}
                />
              ))}
            </g>

            <g data-part="drop" className={styles.drop}>
              <path d="M262 -4 C 269 7, 275 14, 275 22 A 13 13 0 0 1 249 22 C 249 14, 255 7, 262 -4 Z" fill="url(#skin-drop)" />
              <ellipse cx="257" cy="22" rx="3" ry="4.5" fill="#fff" fillOpacity="0.65" />
            </g>
            <ellipse data-part="splash" className={styles.drop} cx="270" cy="96" rx="30" ry="7" fill="none" stroke="#a3364f" strokeOpacity="0.5" strokeWidth="1.2" />
          </svg>

          {LAYERS.map((layer, i) => (
            <span
              key={layer}
              aria-hidden="true"
              className={`${styles.layerLabel} ${depth.layers.includes(i) ? styles.layerOn : ""}`}
              style={{ top: ["25.2%", "41%", "78%"][i] }}
            >
              {layer}
            </span>
          ))}
        </div>
        <figcaption className={styles.caption}>Pojednostavljen prikaz kože.</figcaption>
      </figure>
    </div>
  );
}

/**
 * The drop falls onto the skin (about 0.6 s), a dotted trail goes down to the depth, then
 * the glow and particles spread there. Returns the animations so they can be stopped when
 * another ingredient is chosen mid-way.
 */
function playDrop(overlay: SVGSVGElement, cy: number): Animation[] {
  const part = (name: string) => overlay.querySelector<SVGElement>(`[data-part="${name}"]`)!;
  const arrive = 840 + cy; // when the trail reaches the depth: deeper takes longer

  const animations = [
    part("drop").animate(
      [
        { transform: "translateY(0)", opacity: 1 },
        { transform: "translateY(82px)", opacity: 1, offset: 0.8 },
        { transform: "translateY(92px) scale(1.6, 0.25)", opacity: 0 },
      ],
      { duration: 620, easing: "cubic-bezier(0.55, 0, 0.9, 0.5)" },
    ),
    part("splash").animate(
      [
        { transform: "scale(0.2)", opacity: 0.9 },
        { transform: "scale(1.4)", opacity: 0 },
      ],
      { duration: 700, delay: 500, easing: EASE },
    ),
    part("trail").animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }], {
      duration: 400 + cy,
      delay: 560,
      easing: "ease-in-out",
      fill: "backwards",
    }),
    part("glow").animate(
      [
        { transform: "scale(0.2)", opacity: 0 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 1100, delay: arrive - 120, easing: EASE, fill: "backwards" },
    ),
  ];

  overlay.querySelectorAll<SVGCircleElement>('[data-part="particle"]').forEach((particle, i) => {
    // Each starts at the centre (moved back by its own offset) and drifts out to its place.
    const from = `translate(${-Number(particle.dataset.dx)}px, ${-Number(particle.dataset.dy)}px) scale(0.2)`;
    animations.push(
      particle.animate([{ transform: from, opacity: 0 }, { transform: "translate(0, 0) scale(1)", opacity: 1 }], {
        duration: 900 + i * 14,
        delay: arrive - 120 + i * 12,
        easing: EASE,
        fill: "backwards",
      }),
    );
  });

  return animations;
}
