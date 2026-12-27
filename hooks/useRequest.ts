import { convexErrorMessage } from "@/lib/errors";
import { requestMachine } from "@/lib/requestMachine";
import { useMachine } from "./useMachine";

/** Runs one request at a time and keeps its error, for a button with nothing to fill in. */
export function useRequest(toMessage: (error: unknown) => string = convexErrorMessage) {
  const [state, send] = useMachine(requestMachine);
  return {
    running: state.status === "running",
    error: state.status === "failed" ? state.error : null,
    dismissError: () => send({ type: "dismissed" }),
    run: async (work: () => Promise<unknown>) => {
      if (!send({ type: "started" })) return;
      try {
        await work();
        send({ type: "succeeded" });
      } catch (error) {
        send({ type: "failed", error: toMessage(error) });
      }
    },
  };
}
