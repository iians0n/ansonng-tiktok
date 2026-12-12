import {
  getDomainNode, getGlobalContext, getVersions, listDomainNodes,
  listPeerMessages, listOpenQuestions, listAgentTasks, runInTransaction,
} from "./db";

/** A single consistent SQLite read, shared by HTTP and the in-process handoff tool. */
export function getHandoffInputs(nodeId: string) {
  return runInTransaction(() => {
    const node = getDomainNode(nodeId);
    if (!node) return null;
    const neighbors = listDomainNodes().filter(peer =>
      peer.id !== nodeId && (peer.dependencies.includes(nodeId) || node.dependencies.includes(peer.id))
    );
    const openQuestions = listOpenQuestions(nodeId);
    const openIds = new Set(openQuestions.map(q => q.id));
    const recent = listPeerMessages(80, nodeId).filter(m => !openIds.has(m.id));
    return {
      node, neighbors, globalContext: getGlobalContext(),
      relatedMessages: [...openQuestions, ...recent],
      tasks: listAgentTasks(-1, { toNodeId: nodeId, activeOnly: true }),
      revision: getVersions().handoff,
    };
  });
}
