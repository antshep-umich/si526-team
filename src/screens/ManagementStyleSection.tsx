import { useEffect, useState } from "react";
import { MANAGEMENT_STYLES, type ManagementStyle } from "../../shared/management.ts";
import { saveManagementStyle, type Household } from "../api/households.ts";
import Button from "../components/Button.tsx";
import OptionCards from "../components/OptionCards.tsx";
import { useToast } from "../components/Toast.tsx";
import styles from "./Profile.module.css";
import { FormError } from "./Screen.tsx";

// SCRUM-105 "Who manages chores", on the profile: the household's choice from Create
// Household. The owner changes it (AC6, AC7); everyone else sees it, read only. Not in Figma
// yet (placeholder): the same cards as Create Household, with Save and Cancel like the
// profile's other sections.

/** SCRUM-72's words for any failed save on the profile (SCRUM-105 AC14 too). */
export const NOT_SAVED = "Changes not saved. Please try again.";

type Props = {
  household: Household;
  onHouseholdChange: (household: Household) => void;
};

export default function ManagementStyleSection({ household, onHouseholdChange }: Props) {
  const showToast = useToast();
  const [style, setStyle] = useState<ManagementStyle>(household.managementStyle);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isOwner = household.role === "owner";

  // Another device (or a notice's reload) may change it; show what's saved.
  useEffect(() => setStyle(household.managementStyle), [household.managementStyle]);

  async function save() {
    setSaving(true);
    setError(null);
    const result = await saveManagementStyle(style);
    setSaving(false);
    if (!result.ok) return setError(NOT_SAVED);
    onHouseholdChange(result.household);
    showToast("Household preferences saved.");
  }

  return (
    <section className={styles.section} aria-labelledby="management-style-heading">
      <div className={styles.sectionHeader}>
        <h2 id="management-style-heading" className={styles.sectionTitle}>
          Who manages chores
        </h2>
        <p className={styles.intro}>Who can edit and reassign {household.name}'s chores.</p>
      </div>
      <OptionCards
        label="Who manages chores"
        hideLabel
        options={MANAGEMENT_STYLES}
        value={style}
        onChange={setStyle}
        disabled={!isOwner}
      />
      {isOwner ? (
        <>
          <FormError message={error} />
          <div className={styles.buttons}>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setStyle(household.managementStyle);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <p className={styles.message}>Only the household owner can change this.</p>
      )}
    </section>
  );
}
