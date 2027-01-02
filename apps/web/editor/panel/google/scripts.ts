import { GoogleProblem } from "./problem";

/** Google's two libraries, as far as we use them. They exist only as scripts. */
interface Libraries {
  google: { accounts: { oauth2: OAuth }; picker: PickerLibrary };
  gapi: {
    load(
      library: "picker",
      then: { callback: () => void; onerror: () => void },
    ): void;
  };
}

interface OAuth {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    prompt: string;
    login_hint: string;
    callback: (answer: TokenAnswer) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestAccessToken(): void };
  hasGrantedAllScopes(answer: TokenAnswer, ...scopes: string[]): boolean;
}

export interface TokenAnswer {
  access_token?: string;
  /** In seconds. */
  expires_in?: number | string;
  error?: string;
}

export interface PickerLibrary {
  PickerBuilder: new () => PickerBuilder;
  DocsView: new (view: string) => DocsView;
  ViewId: { SPREADSHEETS: string; FORMS: string };
  DocsViewMode: { LIST: string };
  Feature: { SUPPORT_DRIVES: string };
}

interface DocsView {
  setMimeTypes(types: string): DocsView;
  setMode(mode: string): DocsView;
  setIncludeFolders(included: boolean): DocsView;
  setEnableDrives(enabled: boolean): DocsView;
}

interface PickerBuilder {
  setAppId(id: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setTitle(title: string): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  addView(view: DocsView): PickerBuilder;
  setCallback(callback: (answer: PickerAnswer) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void; dispose(): void };
}

export interface PickerAnswer {
  /** `picked`, `cancel` or `error`. Google also tells of others, such as `loaded`. */
  action: string;
  docs?: { id: string; name: string }[];
}

const NOT_REACHED =
  "Google could not be reached. Check your connection, and whether something in your browser blocks Google.";

const loading = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  const already = loading.get(src);
  if (already) return already;
  const loaded = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      // The next try loads it again.
      loading.delete(src);
      script.remove();
      reject(new GoogleProblem(NOT_REACHED));
    };
    document.head.append(script);
  });
  loading.set(src, loaded);
  return loaded;
}

const libraries = () => window as unknown as Libraries;

export async function loadOAuth(): Promise<OAuth> {
  await loadScript("https://accounts.google.com/gsi/client");
  return libraries().google.accounts.oauth2;
}

export async function loadPicker(): Promise<PickerLibrary> {
  await loadScript("https://apis.google.com/js/api.js");
  await new Promise<void>((resolve, reject) =>
    libraries().gapi.load("picker", {
      callback: resolve,
      onerror: () => reject(new GoogleProblem(NOT_REACHED)),
    }),
  );
  return libraries().google.picker;
}
