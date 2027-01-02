/** While somebody types or a dialog is open, the keys are not for the canvas. */
export function shouldSuppressShortcut(
  activeTagName: string | undefined,
  isContentEditable: boolean,
  hasOpenDialog: boolean,
): boolean {
  if (hasOpenDialog || isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(
    activeTagName?.toUpperCase() ?? "",
  );
}
