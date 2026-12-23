import { useRef, useState, type KeyboardEvent } from "react";

import type { components } from "../lib/api/schema";
import { formatCompact, formatLongDay, formatMoney, formatOrderCount, formatShortDay } from "../lib/format";
import { BlockError } from "./BlockError";
import { useOrderStats } from "./queries";

import blocks from "./blocks.module.css";
import styles from "./DailyChart.module.css";

type Day = components["schemas"]["OrderDay"];

/**
 * Order value per day, the last 30 days, as columns. Drawn with plain HTML and CSS: one
 * series, one colour, no legend (the heading says what it is). Hover or keyboard focus on
 * a column shows its day; the same numbers are in the table under it, so nothing depends
 * on hovering.
 */
export function DailyChart() {
  const stats = useOrderStats();

  return (
    <section className={blocks.panel} aria-labelledby="chart-heading">
      <div className={blocks.header}>
        <h2 id="chart-heading">Vrednost porudžbina po danu</h2>
        <span className={blocks.muted}>Poslednjih 30 dana</span>
      </div>
      {stats.isPending ? (
        <div className={styles.skeleton} aria-busy="true" aria-label="Učitavanje grafikona" />
      ) : stats.isError ? (
        <BlockError message="Grafikon trenutno nije učitan." onRetry={() => void stats.refetch()} />
      ) : (
        <>
          <Columns days={stats.data.daily} />
          <DayTable days={stats.data.daily} />
        </>
      )}
    </section>
  );
}

function Columns({ days }: { days: Day[] }) {
  // The column whose tooltip shows (hover or focus), and the one Tab lands on.
  const [active, setActive] = useState<number | null>(null);
  const [tabStop, setTabStop] = useState(days.length - 1);
  const columns = useRef<(HTMLLIElement | null)[]>([]);

  const values = days.map((day) => Number(day.value));
  const ticks = niceTicks(Math.max(...values));
  const top = ticks[ticks.length - 1];
  const empty = values.every((value) => value === 0);

  // One Tab stop for the whole chart, arrows move between days (instead of 30 Tab presses).
  function onKeyDown(event: KeyboardEvent, index: number) {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: days.length - 1 }[event.key];
    if (next === undefined || next < 0 || next >= days.length) return;
    event.preventDefault();
    setTabStop(next);
    columns.current[next]?.focus();
  }

  return (
    <div className={styles.chart}>
      <div className={styles.plot}>
        {ticks.map((tick) => (
          <div key={tick} className={styles.gridline} style={{ bottom: `${(tick / top) * 100}%` }}>
            <span className={styles.tick}>{formatCompact(tick)}</span>
          </div>
        ))}

        <div className={styles.area}>
          <ol
            className={styles.columns}
            aria-label="Vrednost porudžbina po danu"
            // A mouse leaving hides the tooltip; a finger lifting doesn't, so a tap can show it.
            onPointerLeave={(event) => event.pointerType === "mouse" && setActive(null)}
          >
            {days.map((day, index) => (
              <li
                key={day.date}
                ref={(element) => {
                  columns.current[index] = element;
                }}
                className={styles.column}
                data-active={active === index}
                tabIndex={index === tabStop ? 0 : -1}
                aria-label={`${formatLongDay(day.date)}: ${formatMoney(day.value)}, ${formatOrderCount(day.orders)}`}
                onPointerEnter={() => setActive(index)}
                onPointerDown={() => setActive(index)}
                onFocus={() => {
                  setActive(index);
                  setTabStop(index);
                }}
                onBlur={() => setActive(null)}
                onKeyDown={(event) => onKeyDown(event, index)}
              >
                <span
                  className={styles.bar}
                  style={{ height: `${(values[index] / top) * 100}%`, animationDelay: `${index * 12}ms` }}
                />
              </li>
            ))}
          </ol>

          {active !== null && <Tooltip day={days[active]} index={active} count={days.length} />}
          {empty && <p className={styles.empty}>U poslednjih 30 dana nije bilo porudžbina.</p>}
        </div>
      </div>

      {/* A date under every 7th column, counted back from today so today is always labelled. */}
      <ol className={styles.axis} aria-hidden="true">
        {days.map((day, index) => (
          <li key={day.date}>{(days.length - 1 - index) % 7 === 0 ? formatShortDay(day.date) : ""}</li>
        ))}
      </ol>
    </div>
  );
}

/** Beside its column (right of it in the first half, left in the second), so it never covers it. */
function Tooltip({ day, index, count }: { day: Day; index: number; count: number }) {
  const side =
    index < count / 2
      ? { left: `calc(${((index + 1) / count) * 100}% + 0.375rem)` }
      : { right: `calc(${((count - index) / count) * 100}% + 0.375rem)` };
  return (
    <div className={styles.tooltip} style={side} aria-hidden="true">
      <span className={styles.tooltipValue}>{formatMoney(day.value)}</span>
      <span>{formatOrderCount(day.orders)}</span>
      <span className={styles.tooltipDay}>{formatLongDay(day.date)}</span>
    </div>
  );
}

/** The same 30 days as a table, newest first: for reading exact numbers, and for screen readers. */
function DayTable({ days }: { days: Day[] }) {
  return (
    <details className={styles.details}>
      <summary>Prikaži kao tabelu</summary>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Dan</th>
            <th scope="col">Porudžbine</th>
            <th scope="col">Vrednost</th>
          </tr>
        </thead>
        <tbody>
          {[...days].reverse().map((day) => (
            <tr key={day.date}>
              <td>{formatLongDay(day.date)}</td>
              <td>{day.orders}</td>
              <td>{formatMoney(day.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/**
 * Round gridline values from 0 to just above the highest day: 0, 10.000, 20.000, 30.000
 * rather than 0, 9.317, 18.634. The step is 1, 2, 2.5 or 5 times a power of ten, chosen so
 * there are about three lines. No orders at all: 0 and 1, so the columns have a scale.
 */
function niceTicks(max: number) {
  if (max <= 0) return [0, 1];
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough)!;
  const ticks = [];
  for (let tick = 0; tick < max + step; tick += step) ticks.push(tick);
  return ticks;
}
