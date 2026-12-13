# Shared plan and human review

Baton gives a team one place to edit a proposed plan. Saving a draft does not assign work. Sharing it puts a proposal in each chosen pod’s inbox. The person at the pod can accept it or send it back with a note.

## Two-minute local rehearsal

1. Run `npm run demo` from the checkout with Node 22.13 or later. Open the **Plan rehearsal** URL the launcher prints. The separate seeded sample already has pods and starts with an empty plan.
2. Enter an idea, such as “Show the right temperature without converting it twice,” then choose **Start local draft**. The template works without a provider.
3. Edit the draft and add two proposed assignments to different pods. For the example, ask one pod to confirm the API unit and the other to check the display conversion. Choose **Save draft**, then **Share proposals**.
4. Under **Pod inbox**, choose the first pod and **Accept**. Switch to the second, leave “Add a below-freezing check,” and **Send back**.
5. Edit only the second assignment, save, and share again. The changed proposal is now version 2 and needs another decision. The first stays accepted on version 1.

The demo discards this plan and its proposals when you quit. To rehearse on a fresh non-demo checkout instead, install dependencies, then run `BATON_DB_PATH="$(mktemp -d)/baton.db" BATON_PLAN_DEMO=1 npm run dev`. Register two pods at [team chat](http://127.0.0.1:3000/team) and open [Shared plan](http://127.0.0.1:3000/dashboard/plan).

On a hosted workspace with a configured provider, **Ask Baton Brain to draft** sends the idea and current pod names to that provider. It suggests up to five editable assignments. Nothing is saved or shared until a person chooses to do so. If the provider is unavailable, the app reports the failure and leaves the local template available.

## What happens under the hood

```mermaid
flowchart LR
    A[Type an idea] --> B[Local template or optional live suggestions]
    B --> C[Edit a draft and save a revision]
    C --> D[Share proposals]
    D --> E[Each pod sees its work and proposal version]
    E --> F[Accept or send back]
    F --> G[Record the decision; start no code]
    E --> H[Changing this assignment makes it pending again]
```

The page reads one shared record from `/api/plan`. A draft save specifies the revision the editor started from. If another editor saved first, Baton rejects the stale save rather than replacing their edits. Sharing compares assignment title, instructions and pod against the currently visible proposal. Only a changed assignment gets a new version and another review. A deleted assignment is marked withdrawn. A decision refers to one exact assignment version.

Baton saves the plan and the activity note in the same SQLite database as the rest of the workspace. The browser refreshes the shared plan while visible. Draft edits in your current tab are preserved if someone else saves; you can copy them before explicitly loading the latest draft. This is a shared text editor with conflict detection, not simultaneous character-by-character editing. The plan stores recent revision labels, not a full document history.

**Local rehearsal roles are not authentication.** The pod picker enables simulated decisions only in a passcode-free, non-cloud loopback process started with `BATON_PLAN_DEMO=1`. A loopback host header alone does not activate it. A hosted shared passcode allows plan editing and publishing, but it cannot approve a named pod’s proposal. Each invited teammate sees a prompt in their terminal, types `/plan`, then `/yes 1` or `/back 1` followed by feedback. The server uses the pod attached to their invitation session, not a selected label. The terminal only sees proposals for that pod. Accepting a proposal records a human decision; it does not start an agent, run commands or send an external notification.

## Code and tests

- [Plan page](../src/app/dashboard/plan/page.tsx): editor, proposal and feedback views.
- [Plan route](../src/app/api/plan/route.ts): request validation, optional draft generation and review policy.
- [Plan storage](../src/lib/shared-plan.ts): version checks, proposal changes and in-app updates.
- [Integration checks](../tests/shared-plan.test.mjs): decision and version conflicts, unrelated approvals, withdrawal, restart, and hosted-style passcode checks.

```sh
npm run build
node --test tests/shared-plan.test.mjs
```
