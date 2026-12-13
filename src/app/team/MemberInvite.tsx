"use client";

import { type FormEvent, useState } from "react";
import { createMemberJoin } from "@/lib/member-join.mjs";
import InviteFields from "./InviteFields";
import styles from "./team.module.css";

type IssuedInvite = { invite: string; expiresAt: string; url: string; command: string; name: string; team: string };

async function manageInvite(body: { action: "invite"; name: string; team: string } | { action: "revoke"; invite: string }) {
  const response = await fetch("/api/member", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not update this invite.");
  return result;
}

export default function MemberInvite({ open }: { open: boolean }) {
  const [name, setName] = useState("");
  const [team, setTeam] = useState("");
  const [issued, setIssued] = useState<IssuedInvite | null>(null);
  const [previousLink, setPreviousLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await manageInvite({ action: "invite", name: name.trim(), team: team.trim() });
      const { command, url } = createMemberJoin(window.location.origin, result.invite);
      setIssued({ invite: result.invite, expiresAt: result.expiresAt, command, url, name: name.trim(), team: team.trim() });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the invite.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(link: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const url = new URL(link);
      const invite = new URLSearchParams(url.hash.slice(1)).get("invite");
      if (url.origin !== window.location.origin || url.pathname !== "/join" || !invite) {
        throw new Error("Paste a private join link issued on this workspace.");
      }
      await manageInvite({ action: "revoke", invite });
      if (issued?.invite === invite) setIssued(null);
      setPreviousLink("");
      setNotice("Invite and any session opened with it have been revoked.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke the invite.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  return (
    <section className={styles.invitePanel} aria-label="Member invites">
      {issued ? (
        <>
          <h2>Invite for {issued.name} · {issued.team}</h2>
          <p>Share one of these privately with this teammate. Either option grants the same single use, until{" "}
            <time dateTime={issued.expiresAt}>{new Date(issued.expiresAt).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}</time>{" "}
            on your clock. The member can read and post team chat and review their own proposed work.</p>
          <InviteFields key={issued.invite} command={issued.command} url={issued.url} />
          <div className={styles.inviteActions}>
            <button type="button" disabled={busy} className={styles.primaryButton} onClick={() => {
              setIssued(null); setName(""); setTeam(""); setNotice(""); setError("");
            }}>Add another member</button>
            <button type="button" disabled={busy} className={styles.textButton} onClick={() => void revoke(issued.url)}>Revoke invite</button>
          </div>
        </>
      ) : (
        <>
          <h2>Invite a teammate</h2>
          <form className={styles.inviteForm} onSubmit={create}>
            <label>Member name<input autoComplete="off" disabled={busy} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>Pod or team<input autoComplete="off" disabled={busy} required maxLength={80} value={team} onChange={(e) => setTeam(e.target.value)} /></label>
            <button className={styles.primaryButton} disabled={busy || !name.trim() || !team.trim()}>Create invite</button>
          </form>
          <details>
            <summary>Revoke a previous invite</summary>
            <form className={styles.inviteForm} onSubmit={(event) => { event.preventDefault(); void revoke(previousLink.trim()); }}>
              <label>Original private join link<input required type="url" autoComplete="off" spellCheck={false} value={previousLink} onChange={(e) => setPreviousLink(e.target.value)} /></label>
              <button className={styles.textButton} disabled={busy || !previousLink.trim()}>Revoke access</button>
            </form>
          </details>
        </>
      )}
      {error && <p role="alert" className={styles.errorBanner}>{error}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
    </section>
  );
}
