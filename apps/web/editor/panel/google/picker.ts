import type { BrowserClient } from "@z8x/core/connections";
import { GoogleProblem } from "./problem";
import { loadPicker, type PickerAnswer } from "./scripts";

/** Everything else that Google tells leaves its window open. */
const ANSWERS = ["picked", "cancel", "error"];

/** What people can choose there, and what Google calls it. */
const KINDS = {
  spreadsheet: {
    view: "SPREADSHEETS",
    type: "application/vnd.google-apps.spreadsheet",
  },
  form: { view: "FORMS", type: "application/vnd.google-apps.form" },
} as const;
export type GoogleFile = keyof typeof KINDS;

/**
 * Opens Google's own window for choosing a file. Choosing one there is also what
 * lets us open it: we ask for no other file. Null if the person chose none, or left
 * the panel.
 */
export async function pickFile(
  kind: GoogleFile,
  { clientId, key }: BrowserClient,
  token: string,
  left: AbortSignal,
): Promise<{ id: string; name: string } | null> {
  const library = await loadPicker();
  if (left.aborted) return null;
  const { DocsView, DocsViewMode, Feature, PickerBuilder, ViewId } = library;
  const view = () =>
    new DocsView(ViewId[KINDS[kind].view])
      .setMimeTypes(KINDS[kind].type)
      // We may not see the files yet, so Google shows no pictures of them.
      .setMode(DocsViewMode.LIST);
  const letGo = letGoOfPage();
  let dispose = () => {};
  try {
    const answer = await new Promise<PickerAnswer>((resolve) => {
      const picker = new PickerBuilder()
        // The project's number, which every client id begins with. Without it,
        // the file is not opened for us.
        .setAppId(clientId.split("-")[0] ?? "")
        .setOAuthToken(token)
        .setDeveloperKey(key)
        .setTitle(`Choose a ${kind}`)
        .addView(view())
        .addView(view().setIncludeFolders(true).setEnableDrives(true))
        .enableFeature(Feature.SUPPORT_DRIVES)
        .setCallback((answer) => {
          if (ANSWERS.includes(answer.action)) resolve(answer);
        })
        .build();
      left.addEventListener("abort", () => resolve({ action: "cancel" }));
      dispose = () => picker.dispose();
      picker.setVisible(true);
    });
    if (answer.action === "error") {
      throw new GoogleProblem("Google's file picker did not work. Try again.");
    }
    const [file] = answer.docs ?? [];
    return file ? { id: file.id, name: file.name } : null;
  } finally {
    dispose();
    letGo();
  }
}

/** In `panel.css`. */
const OPEN = "google-window-open";

/**
 * The panel is a dialog: it takes the focus back from everything outside of it,
 * lets nothing there be clicked, and closes when somebody tries. Google's window
 * is outside of it. Returns what gives the page back to the panel.
 */
function letGoOfPage(): () => void {
  // A class, because the panel and its lists write their own style there, also when
  // one of them closes while Google's window opens.
  document.body.classList.add(OPEN);
  const keep = (event: Event) => {
    const isEscape = event instanceof KeyboardEvent && event.key === "Escape";
    if (!(event instanceof KeyboardEvent) || isEscape) event.stopPropagation();
  };
  const events = ["focusin", "focusout", "pointerdown", "keydown"];
  // On the window and before anything else, so the dialog never hears of them.
  for (const name of events) window.addEventListener(name, keep, true);
  return () => {
    for (const name of events) window.removeEventListener(name, keep, true);
    document.body.classList.remove(OPEN);
  };
}
