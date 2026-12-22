import { useSyncExternalStore } from "react";

/** A value that components can watch. Setting it redraws only who reads it. */
export class Value<T> {
  private readonly listeners = new Set<() => void>();
  constructor(private current: T) {}

  get = (): T => this.current;

  set = (next: T): void => {
    if (Object.is(next, this.current)) return;
    this.current = next;
    for (const listener of [...this.listeners]) listener();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

/** The part of a value that `read` picks. It must return the same object twice. */
export function useValue<T>(value: Value<T>): T;
export function useValue<T, Part>(
  value: Value<T>,
  read: (current: T) => Part,
): Part;
export function useValue<T>(
  value: Value<T>,
  read: (current: T) => unknown = (current) => current,
) {
  const get = () => read(value.get());
  return useSyncExternalStore(value.subscribe, get, get);
}
