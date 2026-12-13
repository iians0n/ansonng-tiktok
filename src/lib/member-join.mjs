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
  async function room(body) {
    const headers = {"Content-Type":"application/json"};
    if (session) headers.Authorization = "Bearer " + session;
    const response = await fetch(endpoint, {method: body ? "POST" : "GET", headers, body: JSON.stringify(body), redirect:"error", signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw Object.assign(Error("Room returned HTTP " + response.status), {status:response.status});
    return response.json();
  }
  const joined = await room({action:"redeem", invite:link.hash.slice(8)});
  session = joined.session;
  if (!session) throw Error("The room did not return a member session.");
  console.log("Connected as " + clean(joined.name) + " (" + clean(joined.team) + ").");
  console.log("Type a message, /read for recent room messages, or /quit.");
  const lines = createInterface({input:process.stdin, output:process.stdout, prompt:"You> "});
  const prompt = () => { if (lines.terminal) lines.prompt(); };
  prompt();
  for await (const line of lines) {
    const message = line.trim();
    if (message === "/quit") break;
    try {
      if (message === "/read") {
        const {messages} = await room();
        if (!messages.length) console.log("No room messages yet.");
        for (const item of messages.slice(-10)) console.log(clean(item.author) + (item.traceLabel ? " [" + clean(item.traceLabel) + "]" : "") + ": " + clean(item.body));
      } else if (message) {
        const result = await room({action:"chat", message, requestId:crypto.randomUUID()});
        console.log("Baton (built-in reply): " + clean(result.reply));
      }
    } catch (error) {
      console.error(clean(error.message));
      if ([401,403,410].includes(error.status)) { console.error("Ask for a fresh invite."); process.exitCode = 1; break; }
      console.error("Use /read to check the room before resending.");
    }
    prompt();
  }
  lines.close();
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
