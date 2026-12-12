import type { HandoffPackage } from "@/lib/types";

/** Client-side state for one pod's compiled handoff. */
export interface HandoffSlot {
  status: "idle" | "loading" | "ready" | "error";
  pkg?: HandoffPackage;
  error?: string;
}
