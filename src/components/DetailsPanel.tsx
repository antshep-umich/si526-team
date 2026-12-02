import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./DetailsPanel.module.css";
import ThemedIcon from "./ThemedIcon.tsx";

/**
 * What drops down under a card: a divider, label and value pairs, an optional pencil in the
 * top right corner, and an optional muted link at the bottom. Figma "Schedule" (837:1483) designs
 * it for a chore card ("Assigned To:", "Chore Details:"); the House tab's rows use it too
 * (Anthony, 2026-11-30), so every dropdown in the app looks the same.
 */
type DetailsPanelProps = {
  /** Label and value pairs, for example ["Assigned To:", "You"]. */
  rows: [string, ReactNode][];
  /** The pencil in the corner, with its accessible name ("Edit Sweep porch"). */
  edit?: { label: string; onClick: () => void };
  /** A link under the rows, such as "View history". */
  link?: ReactNode;
  /** A muted line under the rows, such as why there's no pencil (SCRUM-62 AC13). */
  note?: string;
};

export default function DetailsPanel({ rows, edit, link, note }: DetailsPanelProps) {
  return (
    <div className={`${styles.panel} ${edit ? styles.withEdit : ""}`}>
      <dl className={styles.facts}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {edit && (
        <button type="button" className={styles.edit} aria-label={edit.label} onClick={edit.onClick}>
          <ThemedIcon name="pencil" />
        </button>
      )}
      {note && <p className={styles.note}>{note}</p>}
      {link}
    </div>
  );
}

/** The panel's muted, underlined link ("View history", "Edit preferences", "Retry"). */
export function DetailsLink({ className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={[styles.link, className].filter(Boolean).join(" ")} {...rest} />;
}
