import { NextRequest, NextResponse } from "next/server";
import { getConfiguredAccessToken } from "@/lib/auth";
import { detectLlmStatus } from "@/lib/db";
import { decideProposal, makeDraft, makeLiveDraft, PlanError, publishPlan, readPlan, readPlanPods, savePlan } from "@/lib/shared-plan";

export const dynamic = "force-dynamic";

function localHost(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) && (!forwarded || forwarded === host);
}

function demoRoles(req: NextRequest) {
  // The ordinary hosted workspace has a shared passcode, not per-pod identity.
  // Local role rehearsal deliberately does not carry approval rights to a hosted workspace.
  const cloud = ["1", "true"].includes(process.env.BATON_CLOUD_MODE?.toLowerCase() ?? "");
  return process.env.BATON_PLAN_DEMO === "1" && !cloud && !getConfiguredAccessToken() && localHost(req);
}

function view(req: NextRequest) {
  return { plan: readPlan(), pods: readPlanPods(), demoRoles: demoRoles(req), liveAvailable: detectLlmStatus().configured };
}

export function GET(req: NextRequest) {
  if (!getConfiguredAccessToken() && !localHost(req)) return NextResponse.json({ error: "Configure a passcode to share a Baton plan." }, { status: 403 });
  return NextResponse.json(view(req), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  try {
    if (!getConfiguredAccessToken() && !localHost(req)) throw new PlanError("Configure a passcode to share a Baton plan.", 403);
    const origin = req.headers.get("origin");
    const protocol = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.slice(0, -1);
    const host = req.headers.get("host");
    if (!host || (origin && origin !== `${protocol}://${host}`)) {
      throw new PlanError("Use the workspace origin.", 403);
    }

    const value: unknown = await req.json().catch(() => null);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new PlanError("Send a JSON object.");
    const body = value as Record<string, unknown>;
    switch (body.action) {
      case "draft":
        if (body.mode === "live") {
          if (!detectLlmStatus().configured) throw new PlanError("No live model is configured. Use the local template.", 409);
          try {
            const draft = await makeLiveDraft(body.idea);
            return NextResponse.json({ ...draft, mode: "live_model" });
          } catch (error) {
            if (error instanceof PlanError) throw error;
            return NextResponse.json({ error: "The model draft was unavailable. Try again or use the local template." }, { status: 502 });
          }
        }
        return NextResponse.json({ document: makeDraft(body.idea), mode: "local_template" });
      case "save":
        savePlan(body.expectedRevision, body.idea, body.document, body.assignments);
        break;
      case "publish":
        publishPlan(body.expectedRevision);
        break;
      case "decide":
        if (!demoRoles(req)) throw new PlanError("A verified member identity is required on a hosted workspace.", 403);
        if (typeof body.podId !== "string") throw new PlanError("Choose a demo pod.");
        decideProposal(body.podId, body.id, body.version, body.decision, body.feedback);
        break;
      default: throw new PlanError("Unknown plan action.");
    }
    return NextResponse.json(view(req));
  } catch (error) {
    if (error instanceof PlanError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Shared plan operation failed.", error);
    return NextResponse.json({ error: "The plan could not be updated." }, { status: 500 });
  }
}
