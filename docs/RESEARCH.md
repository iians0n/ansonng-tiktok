# From a coordination problem to a testable product idea

[Walkthrough](../README.md) · [Requirements](REQUIREMENTS.md) · [Design decisions](DESIGN_DECISIONS.md) · [Field tests](FIELD_TESTS.md)

## The question behind the design

Suppose a dashboard shows 57° and the API returns 14. Is one team wrong? Both values can be correct. The missing information is the unit each team owns, where conversion happens and who confirmed it. A new developer needs that answer before changing the code.

I used this kind of failure to narrow the project. Can someone taking over a change recover the decision, the evidence and the next action without asking the original developer to reconstruct the session?

This is a design review of a working prototype. The sources below were checked for this assessment revision. They help evaluate the product hypothesis and compare approaches. They do not establish when the original implementation decisions were made.

## 1. What is worth investigating?

| Evidence | What I take from it | What I would still test |
| --- | --- | --- |
| Ko, DeLine and Venolia observed 17 developers in [Information Needs in Collocated Software Development Teams, ICSE 2007](https://www.microsoft.com/en-us/research/publication/information-needs-in-collocated-software-development-teams/). People often sought information about coworkers and artifacts. Questions about intended behavior and rationale were frequently deferred. | Put ownership and the reason for a decision next to the work. | This was a small study before contemporary coding agents. Do the same gaps recur when a teammate inherits an agent’s work? |
| [Google Research’s 2022 study of developer productivity](https://research.google/pubs/what-improves-developer-productivity-at-google-code-quality/) examined 39 factors and identified communication, goals and priorities among the factors related to perceived productivity. | Make the shared goal and current rules available across repositories. Keep changes visible to each owner. | The study does not measure Baton. Do users read a changed rule and apply it correctly, or just acknowledge it? |
| The [2025 Stack Overflow Developer Survey](https://survey.stackoverflow.co/2025/ai/) recorded 33,244 responses to the AI accuracy question. About 46% expressed distrust and 33% expressed trust. | Treat generated answers and reports as suggestions. Keep confirmation and completion explicit in the dashboard. | The respondents are a self-selected sample. How often do reviewers actually check a source or run a test before accepting a report? |

The useful connection is that the next developer needs both a decision and a reason to believe it. A longer model summary alone does not guarantee either.

## 2. What can a team already do?

I compared public product documentation against the same handoff scenario. These are existing workflows a team could use separately or together. This comparison covers documented capabilities. It is not a hands-on benchmark or a claim about missing features.

| Existing workflow | Useful idea | Decision for Baton |
| --- | --- | --- |
| [OpenAI Codex project instructions](https://developers.openai.com/codex/guides/agents-md/) apply guidance from instruction files at different scopes. | A new coding session can pick up project conventions from the checkout. | Leave durable instructions in files. Put frequently changing questions, assignments and acknowledgements in a workspace that both checkouts can query. |
| [Linear issue delegation](https://linear.app/docs/assigning-issues) lets an agent work on an issue while a teammate retains ownership. | Delegating work and being accountable for the result are separate responsibilities. | Keep a human owner on the pod. Track the assignment and progress report separately from the decision to accept it. |
| [GitHub Copilot’s issue workflow](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/kick-off-a-task) can turn an issue into a pull request for review. | A code change belongs in a reviewable artifact. | Keep Git and project tests authoritative for the implementation. Baton can record the contract and point to the work. A task status alone cannot verify a code change. |
| [Google Jules plan review](https://jules.google/docs/review-plan) gives a user a chance to inspect a plan and give feedback before implementation. | Review is most useful at a consequential decision. | Make the generated suggestion visible while the question is still open. A reviewer can check the schema, edit the reply or ask for evidence. |

The lowest-cost alternative is a pinned issue with the owner, contract, test link and next action. I would start there for one repository with infrequent handoffs. Baton becomes worth trying when multiple working folders depend on the same decision and someone has to keep copying changes into separate briefs. If a pinned issue performs just as well in that situation, the extra service is hard to justify.

## 3. Turn observations into engineering choices

- **Find the right owner.** A tool name can appear in multiple repositories. Route by stable pod ID and display the owner, service and agent together.
- **Keep changes coherent.** A shared rule can change while a handoff is being generated. Read the inputs in one transaction and check their revision again before caching the result.
- **Support both audiences.** A person wants a brief next action. A coding client needs explicit constraints, file boundaries and identifiers. Generate both from the same records.
- **Keep the client replaceable.** The [Model Context Protocol architecture](https://modelcontextprotocol.io/docs/learn/architecture) describes the host, client and server boundary. Baton’s stdio adapter translates editor tool calls to the same HTTP operations used by other clients. The protocol does not own the database or the acceptance policy.
- **Make failure observable.** Preserve drafts, distinguish generated suggestions from submitted answers, and expose the execution mode. Test lost responses and retries against the actual persistence layer.

See the [requirements and acceptance criteria](REQUIREMENTS.md) for how to challenge these choices and [design decisions](DESIGN_DECISIONS.md) for their costs.

## 4. How I would validate the product claim

Give two developers equivalent changes across two small services. Have one leave a pinned issue and the other a Baton handoff. Swap the order on a second task so familiarity with the app does not always favor one method. Keep the code, evidence and expected answer comparable.

The incoming developer has to identify the owner, explain the contract, find one rejected approach, and make the next correct change. Measure the time until a correct answer, wrong assumptions, follow-up requests and the outgoing developer’s documentation effort. Check the actual patch and test result. A faster but incorrect handoff is a failure.

The [local exercises](FIELD_TESTS.md) verify the mechanics of that experiment. They do not include a participant study, measured productivity gains, revenue projections or a market-size estimate.
