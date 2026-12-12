import type { DomainNode } from "./types";

function labels(node: DomainNode) {
  const agent = node.activeAgent.replace(/\s*\(MCP\)$/i, "").trim();
  return [node.name, agent, agent.split(/\s+/)[0]].map(label => label.toLowerCase());
}

/** IDs always win. A shared label is not enough to identify an assignee. */
export function matchingPods(query: string, nodes: DomainNode[]) {
  const key = query.trim().toLowerCase().replace(/^@/, "");
  if (!key) return [];
  const exact = nodes.find(n => n.id.toLowerCase() === key);
  return exact ? [exact] : nodes.filter(n => labels(n).includes(key));
}

/** Consume longest labels first, so @auth-v2 does not also address @auth. */
export function routeMentions(text: string, nodes: DomainNode[]) {
  const aliases = new Set(["baton brain", ...nodes.flatMap(n =>
    [n.id.toLowerCase(), ...labels(n), n.humanOwner.toLowerCase()])]);
  const sorted = Array.from(aliases).filter(Boolean).sort((a,b) => b.length - a.length);
  const lower = text.toLowerCase();
  const mentions = new Set<string>();
  const ambiguous = new Set<string>();
  const podIds = new Set<string>();
  for (let i = 0; i < lower.length; i++) {
    if (lower[i] !== "@" || (i && /[\w@]/.test(lower[i-1]))) continue;
    const start = i+1;
    const label = sorted.find(value => lower.startsWith(value, start) &&
      !/[\p{L}\p{N}_-]/u.test(lower[start+value.length] || ""));
    if (!label) continue;
    i += label.length;
    const matches = matchingPods(label, nodes);
    if (matches.length > 1) {
      ambiguous.add(`@${label} matches ${matches.map(n => "@"+n.id).join(", ")}. Use a pod ID.`);
    } else if (matches.length === 1) {
      podIds.add(matches[0].id);
      mentions.add(matches[0].id);
    } else {
      mentions.add(label === "baton brain" ? "Baton Brain" : text.slice(start, start+label.length));
    }
  }
  return {mentions: [...mentions], podIds: [...podIds], ambiguous: [...ambiguous]};
}
