import type { FormValue, Setting } from "../form";

/** What the component of every kind of field gets. */
export interface FieldProps<Value extends FormValue = FormValue> {
  setting: Setting;
  value: Value;
  onChange: (value: Value) => void;
  /** Its place in the settings, such as `cases.0.value`. */
  place: string;
  /** For the control, so that the label and the messages belong to it. */
  control: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
    /** Nothing uses the setting now. */
    disabled?: boolean;
  };
  /** Inside a folded group, where everything is smaller. */
  isSmall: boolean;
  /** Beside other fields in one row. */
  isNarrow?: boolean;
}
