/**
 * Explicit state machines. A machine is a table: for each state, the events it answers and the state
 * each one leads to. An event that a state doesn't list is refused, so "submit while saving" or a late
 * answer to a cancelled request changes nothing. Run one in a component with `hooks/useMachine.ts`.
 */
export type State = { status: string };
export type Event = { type: string };

/** The next state, or null to refuse the event. */
type Handler<S, From, E> = (state: From, event: E) => S | null;

export interface Machine<S extends State, E extends Event> {
  /** What it is for, in one sentence. Shown in docs/state-machines.md, like `states`. */
  about: string;
  /** What each state means. */
  states: Record<S["status"], string>;
  initial: S;
  on: {
    [Status in S["status"]]: {
      [Type in E["type"]]?: Handler<S, Extract<S, { status: Status }>, Extract<E, { type: Type }>>;
    };
  };
}

/** The state after `event`, or null when the current state refuses it. */
export function transition<S extends State, E extends Event>(machine: Machine<S, E>, state: S, event: E): S | null {
  const handlers = machine.on[state.status as S["status"]];
  const handler = handlers[event.type as E["type"]] as Handler<S, S, E> | undefined;
  return handler ? handler(state, event) : null;
}

/** A running machine. `send` returns whether the event was accepted, and the new state is there at once. */
export function createStore<S extends State, E extends Event>(machine: Machine<S, E>) {
  let state = machine.initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    send: (event: E): boolean => {
      const next = transition(machine, state, event);
      if (next === null) return false;
      if (next !== state) {
        state = next;
        listeners.forEach((listener) => listener());
      }
      return true;
    },
  };
}

let lastRequestId = 0;

/**
 * Names one request, for a state that can be left before its request finishes. The state keeps the id,
 * the answer carries it, and the machine refuses an answer whose id isn't the current one.
 */
export const newRequestId = () => ++lastRequestId;
