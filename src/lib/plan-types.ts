export type Assignment = { id: string; podId: string; title: string; instructions: string };

export type Proposal = Assignment & {
  version: number;
  status: "pending" | "accepted" | "sent_back" | "withdrawn";
  feedback?: string;
  updatedAt: string;
};

export type SharedPlan = {
  revision: number;
  idea: string;
  document: string;
  assignments: Assignment[];
  proposals: Proposal[];
  history: { revision: number; change: string; at: string }[];
};

export type PlanPod = { id: string; name: string; owner: string };
export type PlanView = { plan: SharedPlan; pods: PlanPod[]; demoRoles: boolean; liveAvailable: boolean };
