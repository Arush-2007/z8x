/** Next.js calls this once, before the web app takes requests. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { prepareSettings } = await import("./start");
  prepareSettings();
}
