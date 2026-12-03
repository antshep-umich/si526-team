import { useId, type ReactNode } from "react";
import styles from "./OptionCards.module.css";
import ThemedIcon from "./ThemedIcon.tsx";

/**
 * Pick one of a few options, each a card with a name and a description (SCRUM-105 "Who manages
 * chores", SCRUM-72 "Assigned method"). The whole card is the button (role="radio"); the
 * chosen one is highlighted. Nothing is chosen while `value` is null.
 */
type OptionCardsProps<T extends string> = {
  label: string;
  options: readonly { id: T; label: string; description: string }[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Under the cards, muted ("You can change this later on your profile."). */
  hint?: ReactNode;
  /** A blocking error, shown under the cards. */
  error?: string | null;
  /** Keep the label for screen readers only, when a heading above already says it. */
  hideLabel?: boolean;
};

export default function OptionCards<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  hint,
  error,
  hideLabel,
}: OptionCardsProps<T>) {
  const id = useId();
  return (
    <div className={styles.group}>
      <p id={`${id}-label`} className={hideLabel ? styles.hiddenLabel : styles.label}>
        {label}
      </p>
      <div
        className={styles.options}
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={error ? `${id}-error` : undefined}
        aria-invalid={error ? true : undefined}
      >
        {options.map((option) => {
          const chosen = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={option.label}
              aria-describedby={`${id}-${option.id}`}
              disabled={disabled}
              className={`${styles.option} ${chosen ? styles.selected : ""}`}
              onClick={() => onChange(option.id)}
            >
              <span className={styles.name}>{option.label}</span>
              <span id={`${id}-${option.id}`} className={styles.description}>
                {option.description}
              </span>
            </button>
          );
        })}
      </div>
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          <ThemedIcon name="alert" />
          {error}
        </p>
      )}
      {hint && <p className={styles.hint}>{hint}</p>}
    </div>
  );
}
