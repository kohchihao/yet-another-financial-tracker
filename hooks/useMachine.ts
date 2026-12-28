import { useState, useSyncExternalStore } from "react";
import { createStore, type Event, type Machine, type State } from "@/lib/machine";

/**
 * Runs a machine for as long as the component is on the page. `send` returns whether the event was
 * accepted. Check it before starting a request, so a double click sends one: `if (!send(...)) return`.
 */
export function useMachine<S extends State, E extends Event>(machine: Machine<S, E>) {
  const [store] = useState(() => createStore(machine));
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  return [state, store.send] as const;
}
