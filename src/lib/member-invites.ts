import { createHash, randomBytes } from "node:crypto";
import { getDb } from "./db";
import { registerTeamMember } from "./team";

const INVITE_LIFETIME_MS = 15 * 60_000;
const SESSION_LIFETIME_MS = 8 * 60 * 60_000;

export const invitePattern = /^bti_[\w-]{43}$/;
const sessionPattern = /^bts_[\w-]{43}$/;

export type MemberIdentity = { id: string; name: string; team: string };
type InviteIdentity = Pick<MemberIdentity, "name" | "team">;

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const issueToken = (prefix: string) => prefix + randomBytes(32).toString("base64url");

function invalidCredential() {
  return Object.assign(new Error("Credential expired, used, revoked or invalid."), { status: 401 });
}

// Each call deliberately creates a separately revocable invitation. The secret is returned once.
export function createMemberInvite({ name, team }: InviteIdentity) {
  const invite = issueToken("bti_");
  const db = getDb();
  const now = Date.now();
  const expiry = now + INVITE_LIFETIME_MS;
  db.transaction(() => {
    db.prepare("DELETE FROM member_invites WHERE COALESCE(session_expires_at, invite_expires_at) <= ?").run(now);
    db.prepare("INSERT INTO member_invites(invite_hash, name, team, invite_expires_at) VALUES (?, ?, ?, ?)")
      .run(digest(invite), name, team, expiry);
  }).immediate();
  return { invite, expiresAt: new Date(expiry).toISOString() };
}

export function redeemMemberInvite(invite: string) {
  if (!invitePattern.test(invite)) throw invalidCredential();
  const db = getDb();
  const hash = digest(invite);
  // Reserving the writer before validation prevents two simultaneous redemptions.
  // Registration, consumption and session creation commit together.
  return db.transaction(() => {
    const now = Date.now();
    const identity = db.prepare(
      `SELECT name, team FROM member_invites WHERE invite_hash = ?
       AND session_hash IS NULL AND revoked_at IS NULL AND invite_expires_at > ?`,
    ).get(hash, now) as InviteIdentity | undefined;
    if (!identity) throw invalidCredential();
    const id = registerTeamMember(identity);
    const session = issueToken("bts_");
    const expiry = now + SESSION_LIFETIME_MS;
    db.prepare(
      "UPDATE member_invites SET member_id = ?, session_hash = ?, session_expires_at = ? WHERE invite_hash = ?",
    ).run(id, digest(session), expiry, hash);
    return { session, ...identity, expiresAt: new Date(expiry).toISOString() };
  }).immediate();
}

// This lookup only accepts a member session. Operators authenticate separately.
export function resolveMemberSession(session: string): MemberIdentity {
  if (!sessionPattern.test(session)) throw invalidCredential();
  const identity = getDb().prepare(
    `SELECT member_id AS id, name, team FROM member_invites
     WHERE session_hash = ? AND session_expires_at > ? AND revoked_at IS NULL`,
  ).get(digest(session), Date.now()) as MemberIdentity | undefined;
  if (!identity) throw invalidCredential();
  return identity;
}

export function withMemberWrite<T>(session: string, write: (member: MemberIdentity) => T): T {
  if (!sessionPattern.test(session)) throw invalidCredential();
  return getDb().transaction(() => write(resolveMemberSession(session))).immediate();
}

export function revokeMemberInvite(invite: string) {
  if (!invitePattern.test(invite)) throw invalidCredential();
  // The same row controls the pending invite and its redeemed session. Revocation is idempotent.
  const { changes } = getDb().prepare(
    "UPDATE member_invites SET revoked_at = COALESCE(revoked_at, ?) WHERE invite_hash = ?",
  ).run(Date.now(), digest(invite));
  if (!changes) throw Object.assign(new Error("Invite was not found."), { status: 404 });
  return { revoked: true };
}
