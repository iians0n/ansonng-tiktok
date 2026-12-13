"use client";

import { useEffect, useState } from "react";
import type { Assignment, PlanView, Proposal } from "@/lib/plan-types";
import styles from "./plan.module.css";

const EMPTY = { idea: "", document: "", assignments: [] as Assignment[] };
const STATUS = { pending: "Needs a decision", accepted: "Accepted", sent_back: "Sent back", withdrawn: "Withdrawn" };

export default function SharedPlanPage() {
  const [view, setView] = useState<PlanView>();
  const [draft, setDraft] = useState(EMPTY);
  const [editingRevision, setEditingRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [actingPod, setActingPod] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = (data: PlanView) => {
    const { plan } = data;
    setDraft({ idea: plan.idea, document: plan.document, assignments: plan.assignments });
    setEditingRevision(plan.revision);
    setDirty(false);
  };

  useEffect(() => {
    const abort = new AbortController();
    async function refresh() {
      try {
        const res = await fetch("/api/plan", { cache: "no-store", signal: abort.signal });
        if (!res.ok) throw new Error("Could not read the shared plan.");
        setView(await res.json());
        setError(previous => previous === "Could not read the shared plan." ? "" : previous);
      } catch {
        if (!abort.signal.aborted) setError("Could not read the shared plan.");
      }
    }
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 3000);
    return () => { abort.abort(); clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!view || dirty) return;
    load(view);
  }, [view, dirty]);

  function edit(updates: Partial<typeof EMPTY>) {
    setDirty(true);
    setDraft(current => ({ ...current, ...updates }));
  }
  function editAssignment(id: string, updates: Partial<Assignment>) {
    edit({ assignments: draft.assignments.map(a => a.id === id ? { ...a, ...updates } : a) });
  }

  async function send(body: object, outcome: string) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const res = await fetch("/api/plan", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Could not update the plan.");
      if (result.mode === "local_template" || result.mode === "live_model") {
        edit({ document: result.document, ...(result.assignments ? { assignments: result.assignments } : {}) });
      } else {
        setView(result);
        if ("action" in body && (body.action === "save" || body.action === "publish")) load(result);
      }
      setNotice(outcome);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the plan.");
    } finally { setBusy(false); }
  }

  function decide(p: Proposal, decision: "accepted" | "sent_back") {
    void send({ action: "decide", id: p.id, version: p.version, podId: actingPod,
      decision, feedback: notes[p.id] ?? "" },
      decision === "accepted" ? "Accepted. Baton has not started any code." : "Sent back with your feedback.");
  }

  const proposals = (view?.plan.proposals ?? []).filter(p => p.status !== "withdrawn");
  const myProposals = proposals.filter(p => actingPod === "" || p.podId === actingPod);
  const podName = (id: string) => view?.pods.find(p => p.id === id)?.name ?? id;
  const staleDraft = dirty && view && editingRevision !== view.plan.revision;
  const incomplete = draft.assignments.some(a => !a.podId || !a.title.trim() || !a.instructions.trim());

  return (
    <main className={styles.page}>
      <nav className={styles.nav}><a href="/team">← Team chat</a><a href="/dashboard">Service dashboard</a></nav>
      <header>
        <p className={styles.eyebrow}>BATON / REVISIONS</p>
        <h1>Shared plan</h1>
        <p>Start with an idea, edit the plan together, then send each pod a proposal to review. Only a person decides when to start.</p>
      </header>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {notice && <p role="status" className={styles.status}>{notice}</p>}
      {staleDraft && <div className={styles.error}>A newer draft is available. Copy any local edits you want to keep, then <button onClick={() => load(view)}>Load latest draft</button>.</div>}
      <section className={styles.panel} aria-labelledby="draft-heading">
        <h2 id="draft-heading">1. Draft the plan</h2>
        <p>Current shared revision: <strong>{view?.plan.revision ?? "loading"}</strong>{dirty && " · Unsaved edits"}</p>
        <label>Idea <input disabled={busy} value={draft.idea} maxLength={800} onChange={e => edit({ idea: e.target.value })} placeholder="e.g. Show weather in the units people expect" /></label>
        <div className={styles.actions}>
          <button disabled={busy || !draft.idea.trim() || Boolean(draft.document.trim())}
            onClick={() => void send({ action: "draft", idea: draft.idea }, "Local template ready. Edit it before sharing.")}>Start local draft</button>
          {view?.liveAvailable && <button disabled={busy || !draft.idea.trim() || Boolean(draft.document.trim()) || !!draft.assignments.length}
            onClick={() => void send({ action: "draft", mode: "live", idea: draft.idea }, "Model draft ready. Check the plan and every assignment before sharing.")}>Ask Baton Brain to draft</button>}
        </div>
        <p className={styles.caption}>The local template uses no model. If enabled, Baton Brain sends your idea and pod names to the configured model and suggests a plan. It neither saves it nor starts work.</p>
        <label>Plan document
          <textarea aria-label="Plan document" disabled={busy} rows={12} value={draft.document} onChange={e => edit({ document: e.target.value })} maxLength={12000} />
        </label>
      </section>
      <section className={styles.panel} aria-labelledby="assign-heading">
        <h2 id="assign-heading">2. Assign proposed work</h2>
        <p>Save edits first. Sharing lets pods review their assignments and leaves other accepted work alone.</p>
        {draft.assignments.map((a, index) => <fieldset key={a.id} className={styles.assignment} disabled={busy}>
          <legend>Assignment {index + 1}</legend>
          <label>Pod <select value={a.podId} onChange={e => editAssignment(a.id, { podId: e.target.value })}>
            <option value="" disabled>Choose a pod</option>
            {view?.pods.map(p => <option key={p.id} value={p.id}>{p.name} · {p.owner}</option>)}
          </select></label>
          <label>Title <input value={a.title} maxLength={100} onChange={e => editAssignment(a.id, { title: e.target.value })} /></label>
          <label>Instructions <textarea aria-label="Instructions" rows={3} value={a.instructions} maxLength={2000} onChange={e => editAssignment(a.id, { instructions: e.target.value })} /></label>
          <button disabled={busy} onClick={() => edit({ assignments: draft.assignments.filter(row => row.id !== a.id) })}>Remove assignment</button>
        </fieldset>)}
        <div className={styles.actions}>
          <button disabled={busy || !view?.pods.length || draft.assignments.length >= 10}
            onClick={() => edit({ assignments: [...draft.assignments,
              { id: crypto.randomUUID(), podId: "", title: "", instructions: "" }] })}>Add assignment</button>
          <button disabled={busy || !dirty || !view || !!staleDraft || incomplete || !draft.idea.trim() || !draft.document.trim()}
            onClick={() => void send({ action: "save", expectedRevision: editingRevision, ...draft }, "Draft saved.")}>Save draft</button>
          <button className={styles.primary} disabled={busy || dirty || !view?.plan.document}
            onClick={() => void send({ action: "publish", expectedRevision: editingRevision }, "Proposals shared. No work has started.")}>Share proposals</button>
        </div>
        {incomplete && <p className={styles.caption}>Choose a pod and fill in the title and instructions for each assignment.</p>}
        {view && !view.pods.length && <p className={styles.caption}>Join a pod in <a href="/team">Team chat</a> first.</p>}
      </section>
      <section className={styles.panel} aria-labelledby="inbox-heading">
        <h2 id="inbox-heading">3. Review the pod inbox</h2>
        {view && (view.demoRoles
          ? <p><strong>Local rehearsal.</strong> Switch pods to try each person’s view. This selector does not verify real identities.</p>
          : <p>Assigned teammates review in their invited terminal. Ask them to type /plan. The shared workspace passcode cannot approve on their behalf.</p>)}
        <label>Pod inbox <select value={actingPod} onChange={e => setActingPod(e.target.value)}>
          <option value="">All pods</option>
          {view?.pods.map(p => <option key={p.id} value={p.id}>{p.name} · {p.owner}</option>)}
        </select></label>
        {myProposals.length === 0 && <p>No proposals in this inbox yet.</p>}
        {myProposals.map(p => <article key={p.id} className={styles.assignment}>
          <p className={styles.caption}>{podName(p.podId)} · Version {p.version} · {STATUS[p.status]}</p>
          <h3>{p.title}</h3>
          <p className={styles.instructions}>{p.instructions}</p>
          {p.feedback && <p><strong>Feedback:</strong> {p.feedback}</p>}
          {p.status === "pending" && p.podId === actingPod && view?.demoRoles && <>
            <label>Feedback (required to send back)
              <input value={notes[p.id] ?? ""} maxLength={500} onChange={e => setNotes(current => ({ ...current, [p.id]: e.target.value }))} />
            </label>
            <div className={styles.actions}>
              <button className={styles.primary} disabled={busy} onClick={() => decide(p, "accepted")}>Accept</button>
              <button disabled={busy || !notes[p.id]?.trim()} onClick={() => decide(p, "sent_back")}>Send back</button>
            </div>
          </>}
        </article>)}
      </section>
      {!!view?.plan.history.length && <section className={styles.panel}><h2>Revision history</h2>
        <ul>{view.plan.history.map(row => <li key={row.revision}>Revision {row.revision} · {row.change}</li>)}</ul>
      </section>}
    </main>
  );
}
