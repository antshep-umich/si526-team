import { useState } from "react";
import { HOUSEHOLD_NAME_MAX_LENGTH } from "../../shared/api.ts";
import { MANAGEMENT_STYLES, type ManagementStyle } from "../../shared/management.ts";
import { createHousehold, type Household } from "../api/households.ts";
import Button from "../components/Button.tsx";
import OptionCards from "../components/OptionCards.tsx";
import TextField from "../components/TextField.tsx";
import Screen, { Actions, FormError } from "./Screen.tsx";

// SCRUM-4 Create a Household (Figma "iPhone 17 - 5"), and SCRUM-105's "Who manages chores"
// under the name: three cards, none chosen at first (Anthony, 2026-12-02). Not in Figma yet.

export const CHOOSE_STYLE = "Choose who manages chores.";

const MAX_NAME = HOUSEHOLD_NAME_MAX_LENGTH;

const ERROR_MESSAGES: Record<string, string> = {
  VALIDATION_ERROR: `Please enter a household name between 1 and ${MAX_NAME} characters.`,
  ALREADY_IN_HOUSEHOLD: "You're already in a household, so you can't create another one.",
  UNAUTHENTICATED: "You need to be signed in to create a household.",
  NETWORK_ERROR: "Couldn't reach the server. Check your connection and try again.",
};
const FALLBACK_ERROR = "Something went wrong. Please try again.";

type CreateHouseholdProps = {
  onCreated: (household: Household) => void;
  onBack: () => void;
};

export default function CreateHousehold({ onCreated, onBack }: CreateHouseholdProps) {
  const [name, setName] = useState("");
  const [style, setStyle] = useState<ManagementStyle | null>(null);
  const [styleError, setStyleError] = useState<string | null>(null);
  const [error, setError] = useState<{ onField: boolean; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    const trimmed = name.trim();

    // Catch obvious mistakes before calling the server; every error shows at once (AGENTS.md).
    const nameError =
      trimmed.length === 0
        ? "Please enter a household name."
        : trimmed.length > MAX_NAME
          ? `That name is too long. Use ${MAX_NAME} characters or fewer.`
          : null;
    setError(nameError ? { onField: true, message: nameError } : null);
    setStyleError(style ? null : CHOOSE_STYLE);
    if (nameError || !style) return;

    setSubmitting(true);
    const result = await createHousehold(trimmed, style);
    setSubmitting(false); // the form stays usable after any outcome

    if (result.ok) return onCreated(result.household);
    setError({
      onField: result.code === "VALIDATION_ERROR",
      message: ERROR_MESSAGES[result.code] ?? FALLBACK_ERROR,
    });
  }

  return (
    <Screen title="Create Household" onSubmit={handleSubmit}>
      <TextField
        label="Household Name"
        placeholder="Enter household name"
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
        disabled={submitting}
        error={error?.onField ? error.message : null}
      />
      <OptionCards
        label="Who manages chores"
        options={MANAGEMENT_STYLES}
        value={style}
        onChange={(next) => {
          setStyle(next);
          setStyleError(null);
        }}
        disabled={submitting}
        error={styleError}
        hint="You can change this later on your profile."
      />
      <Actions>
        <Button type="submit" fullWidth disabled={submitting}>
          {submitting ? "Creating…" : "Create a household"}
        </Button>
        <FormError message={error && !error.onField ? error.message : null} />
        <Button variant="outline" fullWidth onClick={onBack} disabled={submitting}>
          Back
        </Button>
      </Actions>
    </Screen>
  );
}
