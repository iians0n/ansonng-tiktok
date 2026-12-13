# Read Baton from the outside in

[Project home](../README.md) · [Presentation script](../DEMO_SCRIPT.md)

Start at the top if you have never seen Baton. Follow the same question through each level. Stop when you have enough detail for your task.

| Level | Question to answer | Guide |
| --- | --- | --- |
| Research | Why investigate this problem? What can existing tools do? | [Research](RESEARCH.md) and [requirements](REQUIREMENTS.md) |
| 1 · Product | Why would I use this? What do I click? | [Reviewer walkthrough](REVIEWER_WALKTHROUGH.md) |
| Quick path · Connect MCP | How do teammates connect an assistant to the shared workspace? | [Dashboard and MCP setup](TEAM.md) |
| 2 · System | Which components own state and which produce views? | [Architecture](ARCHITECTURE.md) |
| 2 · Design rationale | Why this shape, what alternatives, and what would change at scale? | [Design decisions and interview guide](DESIGN_DECISIONS.md) |
| 3 · One operation | What changes between an open question and a downloaded answer? | [Request trace](TRACE.md) |
| 4 · Interfaces | What can a client send? What is safe to retry? | [HTTP routes](API.md) and [CLI and MCP tools](CLI.md) |
| 5 · Implementation | Where does the behavior live and how can I change it? | [Codebase guide](CODEBASE_GUIDE.md) |
| 6 · Evidence | How can I reproduce the behavior and its failure cases? | [Testing guide](TESTING_GUIDE.md) and [hands-on lab](FIELD_TESTS.md) |

**Running it yourself?** Use [Setup and operation](SETUP.md) to choose a temporary example, persistent workspace, optional provider or local checkout. The public `/docs` page inside the app is a quick reference. These files cover implementation details.

**In a hurry?** Open `/dashboard?connect=1`, copy the MCP endpoint into a compatible Streamable HTTP client, and ask it to catch you up. Shared messages appear in the pinned **Baton Brain** space. See the [quick guide](TEAM.md).

## Glossary

| Term | Meaning in Baton |
| --- | --- |
| Workspace | A project goal, its rules, pods and history in one SQLite database. A server serves one workspace. |
| Pod / node | A person, coding agent and service boundary. `nodeId` is the routing key. Several pods can use the same agent product. |
| Space / thread | A channel and a conversation rooted at one chat message. They provide context for humans. |
| Peer question | A separate, addressed request for a fact. `messageId` identifies the question to close. |
| Assignment | A task with `taskId`, requester, assignee, instructions, priority and lifecycle status. |
| Contract | What a pod publishes for consumers, such as an event shape. A published statement still needs evidence. |
| ADR | Architecture decision record. Active decisions explain the current design and can constrain future work. |
| Dead end | A rejected approach paired with a reason. Travels with the handoff. |
| Rules / ACK | Shared constraints and the last rules version a pod received. Acknowledging receipt does not prove compliance. |
| Handoff | The human brief and agent Markdown compiled from one snapshot. It is a point-in-time export. |
| MCP | Model Context Protocol. Baton supports the existing local stdio adapter and a remote Streamable HTTP endpoint at `/api/mcp`; both operate on the same server-owned workspace. |
| Local synthesis / `replay` | The historical wire value `replay` means the app can compose output locally from current records. The handoff does not play back a provider transcript. |
| Revision / ETag | The revision tracks handoff inputs. The ETag lets the dashboard skip an unchanged state response. Neither is the human-readable rules version. |
