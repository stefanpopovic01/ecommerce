import styles from "./AttributesEditor.module.css";
import { row, type AttributeRow } from "./productValues";

/**
 * Name/value rows ("Tip kože: Suva", "Zapremina: 30 ml"), for a product and for a variant.
 * Rows come and go; empty ones are dropped on save (attributesToApi).
 */
export function AttributesEditor({
  rows,
  onChange,
  errors,
}: {
  rows: AttributeRow[];
  onChange: (rows: AttributeRow[]) => void;
  /** From checkAttributes: a message for each row that's wrong, by row id. */
  errors: Record<number, string>;
}) {
  function setRow(id: number, changes: Partial<AttributeRow>) {
    onChange(rows.map((old) => (old.id === id ? { ...old, ...changes } : old)));
  }

  return (
    <>
      {rows.length > 0 && (
        <ul className={styles.rows}>
          {rows.map((attribute, index) => {
            const error = errors[attribute.id];
            const errorId = `attribute-${attribute.id}-error`;
            return (
              <li key={attribute.id} className={styles.row}>
                <input
                  className="input"
                  aria-label={`Naziv osobine ${index + 1}`}
                  placeholder="Naziv"
                  value={attribute.name}
                  onChange={(event) => setRow(attribute.id, { name: event.target.value })}
                  maxLength={64}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? errorId : undefined}
                />
                <textarea
                  className={`input ${styles.value}`}
                  aria-label={`Vrednost osobine ${index + 1}`}
                  placeholder="Vrednost"
                  value={attribute.value}
                  onChange={(event) => setRow(attribute.id, { value: event.target.value })}
                  rows={1}
                />
                <button
                  type="button"
                  className="button button-small"
                  aria-label={`Ukloni osobinu ${attribute.name || index + 1}`}
                  onClick={() => onChange(rows.filter((old) => old.id !== attribute.id))}
                >
                  Ukloni
                </button>
                {error && (
                  <p id={errorId} className={styles.error}>
                    {error}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div>
        <button type="button" className="button button-small" onClick={() => onChange([...rows, row()])}>
          Dodaj osobinu
        </button>
      </div>
    </>
  );
}
