// Keep this as literal, inspectable source. The browser bundles the builder, but
// the recipient runs the same Node program with no download or local checkout.
const terminalClient = String.raw`
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";
const clean = value => stripVTControlCharacters(String(value)).replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
try {
  const link = new URL(process.argv[1]);
  const local = link.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(link.hostname);
  if ((link.protocol !== "https:" && !local) || link.username || link.password || link.pathname !== "/join" || link.search || !/^#invite=bti_[A-Za-z0-9_-]{43}$/.test(link.hash)) throw Error("Invalid invite link. Ask for a fresh HTTPS invite.");
  const endpoint = new URL("/api/member", link);
  let session;
  async function room(body, cancel) {
    const headers = {"Content-Type":"application/json"};
    if (session) headers.Authorization = "Bearer " + session;
    const timeout = AbortSignal.timeout(15000);
    const response = await fetch(endpoint, {method: body ? "POST" : "GET", headers, body: JSON.stringify(body), redirect:"error", signal:cancel ? AbortSignal.any([timeout,cancel]) : timeout});
    if (!response.ok) throw Object.assign(Error("Room returned HTTP " + response.status), {status:response.status});
    return response.json();
  }
  const joined = await room({action:"redeem", invite:link.hash.slice(8)});
  session = joined.session;
  if (!session) throw Error("The room did not return a member session.");
  console.log("Connected as " + clean(joined.name) + " (" + clean(joined.team) + ").");
  console.log("Type a message, /read for room chat, /plan for your proposals, or /quit.");
  const lines = createInterface({input:process.stdin, output:process.stdout, prompt:"You> "});
  const updates = new AbortController();
  const stop = () => { updates.abort(); lines.close(); };
  lines.on("SIGINT", stop);
  process.once("SIGINT", stop);
  let listed = [], watching = false;
  const seen = new Map();
  const prompt = () => { if (lines.terminal) lines.prompt(); };
  async function watchPlan() {
    if (watching || updates.signal.aborted) return;
    watching = true;
    try {
      const {proposals} = await room({action:"plan"},updates.signal);
      for (const p of proposals) {
        const prior = seen.get(p.id);
        const state = p.version + ":" + p.status;
        if (prior === state) continue;
        seen.set(p.id,state);
        if (p.status === "pending") console.log((prior ? "Updated proposal: " : "New proposal: ") + clean(p.title) + " (v" + p.version + "). Type /plan to review.");
        if (prior && p.status === "withdrawn") console.log("Proposal withdrawn: " + clean(p.title));
      }
    } catch (error) {
      if (!updates.signal.aborted && [401,403].includes(error.status)) {
        console.error("This member session is no longer active. Ask for a fresh invite.");
        process.exitCode = 1;
        stop();
      }
    } finally { watching = false; }
  }
  const timer = setInterval(watchPlan,3000);
  timer.unref();
  void watchPlan();
  prompt();
  try { for await (const line of lines) {
    const message = line.trim();
    if (message === "/quit") break;
    try {
      if (message === "/read") {
        const {messages} = await room();
        if (!messages.length) console.log("No room messages yet.");
        for (const item of messages.slice(-10)) console.log(clean(item.author) + (item.traceLabel ? " [" + clean(item.traceLabel) + "]" : "") + ": " + clean(item.body));
      } else if (message === "/plan") {
        const {proposals} = await room({action:"plan"},updates.signal);
        listed = proposals.filter(p => p.status === "pending");
        if (!listed.length) console.log("No proposals are waiting for your decision.");
        for (const [index,p] of listed.entries()) console.log((index+1)+". "+clean(p.title)+" (v"+p.version+"): "+clean(p.instructions));
        if (listed.length) console.log("Use /yes 1 to accept or /back 1 followed by feedback to send it back.");
      } else if (/^\/(yes|back)\b/.test(message)) {
        const match = /^\/(yes|back)\s+(\d+)(?:\s+(.+))?$/.exec(message);
        const proposal = match && listed[Number(match[2])-1];
        if (!proposal || (match[1] === "back" && !match[3])) {
          console.log("Type /plan first, then /yes NUMBER or /back NUMBER FEEDBACK.");
        } else {
          const accepting=match[1] === "yes";
          await room({action:"decide",id:proposal.id,version:proposal.version,decision:accepting ? "accepted" : "sent_back",feedback:match[3]},updates.signal);
          listed = [];
          console.log(accepting ? "Accepted. You can start when ready; Baton has not run any code." : "Sent back with your feedback.");
        }
      } else if (message) {
        const result = await room({action:"chat", message, requestId:crypto.randomUUID()});
        console.log("Baton (built-in reply): " + clean(result.reply));
      }
    } catch (error) {
      console.error(clean(error.message));
      if ([401,403,410].includes(error.status)) { console.error("Ask for a fresh invite."); process.exitCode = 1; break; }
      if (error.status === 409) console.error("The item changed or was already reviewed. Type /plan for the latest version.");
      else console.error("Use /read to check the room before resending.");
    }
    prompt();
  } } finally {
    clearInterval(timer);
    stop();
    process.off("SIGINT",stop);
  }
} catch (error) { console.error("Could not join: " + clean(error.message) + ". Ask for a fresh invite."); process.exitCode = 1; }
`.trim().split("\n").map(line => line.trim()).join(" ");

const shellArgument = value => "'" + value.replaceAll("'", "'\\''") + "'";

/**
 * Build a URL and one pasteable POSIX-shell command from a browser origin and
 * the short-lived invite returned by the server. Neither includes a session.
 * @param {string} origin
 * @param {string} invite
 */
export function createMemberJoin(origin, invite) {
  const base = new URL(origin);
  const local = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.origin !== origin || (base.protocol !== "https:" && !local)) {
    throw new Error("Member invites require an HTTPS origin or loopback HTTP.");
  }
  if (typeof invite !== "string" || !/^bti_[A-Za-z0-9_-]{43}$/.test(invite)) {
    throw new Error("Invalid member invite.");
  }
  const url = new URL("/join", base);
  url.hash = "invite=" + invite;
  return {
    url: url.href,
    command: "node --input-type=module -e " + shellArgument(terminalClient) + " " + shellArgument(url.href),
  };
}
