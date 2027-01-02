"use client";

import { type ComponentType, useEffect, useReducer } from "react";
import { toast } from "./toast";

/** A component whose code the browser downloads when it is first drawn. */
export type Later<Props> = ComponentType<Props & { onFailed?: () => void }> & {
  /** Starts the download, such as when the pointer comes near. */
  preload: () => void;
};

export const tellNotLoaded = () =>
  toast.error(
    "This part of the page could not be loaded. Check your connection and try again.",
  );

/**
 * Keeps the code of a menu, a dialog or a panel out of the first download. Until
 * it is there, nothing is drawn. If the download fails, the person is told and
 * the next try starts again. `React.lazy` would replace the whole page instead.
 */
export function later<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): Later<Props> {
  let Loaded: ComponentType<Props> | undefined;
  const fetch = async () => {
    Loaded ??= await load();
  };

  // biome-ignore lint/correctness/noComponentHookFactories: `later` is called once per component, outside of any other
  function LaterComponent({
    onFailed,
    ...props
  }: Props & { onFailed?: () => void }) {
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    // biome-ignore lint/correctness/useExhaustiveDependencies: it loads once, when it is first drawn
    useEffect(() => {
      if (Loaded) return;
      fetch().then(redraw, () => {
        tellNotLoaded();
        onFailed?.();
      });
    }, []);
    return Loaded ? <Loaded {...(props as unknown as Props)} /> : null;
  }
  return Object.assign(LaterComponent, {
    preload: () => void fetch().catch(() => {}),
  });
}
