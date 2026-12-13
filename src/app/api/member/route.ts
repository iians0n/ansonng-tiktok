import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AUTH_COOKIE_NAME, getConfiguredAccessToken, isAuthorizedRequest } from "@/lib/auth";
import {
  createMemberInvite,
  redeemMemberInvite,
  resolveMemberSession,
  revokeMemberInvite,
  withMemberWrite,
} from "@/lib/member-invites";
import { getTeamMessages, postMemberChat } from "@/lib/team";
import { decideProposal, readPlan } from "@/lib/shared-plan";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });
const bearer = (req: NextRequest) => /^Bearer ([\w-]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
const memberCredential = /bt[is]_[\w-]{43}/;
const label = z.string().trim().min(1).max(80)
  .refine(value => !/[\u0000-\u001f\u007f]/.test(value) && !memberCredential.test(value));
const invite = z.string().min(1).max(80);
const requestBody = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("invite"), name: label, team: label }),
  z.strictObject({ action: z.literal("revoke"), invite }),
  z.strictObject({ action: z.literal("redeem"), invite }),
  z.strictObject({ action: z.literal("plan") }),
  z.strictObject({
    action: z.literal("decide"),
    id: label,
    version: z.number().int().positive(),
    decision: z.enum(["accepted", "sent_back"]),
    feedback: z.string().trim().max(500).refine(value => !memberCredential.test(value)).optional(),
  }),
  z.strictObject({
    action: z.literal("chat"),
    message: z.string().trim().min(1).max(2000).refine(value => !memberCredential.test(value)),
    requestId: z.string().trim().min(1).max(120),
  }),
]);

function boundary(req: NextRequest) {
  if (!getConfiguredAccessToken()) return json({ error: "Member access requires a protected workspace." }, 403);
  if (req.nextUrl.search) return json({ error: "Send credentials in the request body or authorization header." }, 400);
  const host = req.headers.get("host")?.toLowerCase();
  const protocol = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.slice(0, -1);
  const origin = req.headers.get("origin");
  if (!host || (protocol !== "https" && !(protocol === "http" && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)))) {
    return json({ error: "A secure workspace connection is required." }, 403);
  }
  if ((origin !== null && origin !== `${protocol}://${host}`) || req.headers.get("sec-fetch-site") === "cross-site") {
    return json({ error: "Use the workspace origin." }, 403);
  }
}

async function operator(req: NextRequest) {
  return isAuthorizedRequest({
    cookieValue: req.cookies.get(AUTH_COOKIE_NAME)?.value,
    authHeader: req.headers.get("authorization"),
    tokenHeader: req.headers.get("x-baton-token"),
  });
}

function failure(error: unknown) {
  if (error instanceof Error && "status" in error && typeof error.status === "number" &&
    [400, 401, 403, 404, 409, 413].includes(error.status)) {
    return json({ error: error.message }, error.status);
  }
  return json({ error: "Member operation failed." }, 500);
}

// Redemption is reachable by a first-time teammate. Limit unauthenticated input,
// including streamed requests without a Content-Length.
async function readBody(req: NextRequest): Promise<unknown> {
  const limit = 16_384;
  const reader = req.body?.getReader();
  if (!reader) return null;
  const pieces: Uint8Array[] = [];
  let count = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    count += value.byteLength;
    if (count > limit) {
      await reader.cancel();
      throw Object.assign(new Error("Request body is too large."), { status: 413 });
    }
    pieces.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(pieces).toString("utf8"));
  } catch {
    return null;
  }
}

export function GET(req: NextRequest) {
  const denied = boundary(req);
  if (denied) return denied;
  try {
    const { name, team } = resolveMemberSession(bearer(req));
    return json({ name, team, messages: getTeamMessages() });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: NextRequest) {
  const denied = boundary(req);
  if (denied) return denied;
  if (req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
    return json({ error: "Use an application/json request body." }, 415);
  try {
    const parsed = requestBody.safeParse(await readBody(req));
    if (!parsed.success) return json({ error: "Invalid member action or fields." }, 400);
    const body = parsed.data;
    switch (body.action) {
      case "invite":
      case "revoke":
        if (!(await operator(req))) return json({ error: "Workspace access required." }, 401);
        return json(body.action === "invite" ? createMemberInvite(body) : revokeMemberInvite(body.invite));
      case "redeem":
        return json(redeemMemberInvite(body.invite));
      case "plan": {
        const member = resolveMemberSession(bearer(req));
        return json({ proposals: readPlan().proposals.filter(proposal => proposal.podId === member.id) });
      }
      case "decide":
        return json(withMemberWrite(bearer(req), member => {
          // Approvals use the pod bound to the redeemed session, never request text.
          const plan = decideProposal(member.id, body.id, body.version, body.decision, body.feedback);
          return { proposals: plan.proposals.filter(proposal => proposal.podId === member.id) };
        }));
      case "chat":
        return json(withMemberWrite(bearer(req), member => postMemberChat(member, body.message, body.requestId)));
    }
  } catch (error) {
    return failure(error);
  }
}
