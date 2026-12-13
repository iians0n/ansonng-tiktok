/** Shared implementation of the ten existing Baton MCP tools. */
export async function executeTool(name, args = {}, callApi, dashboardUrl = "") {
  // 1. baton_sync_context: Auto-ACK latest PM rules, fetch unread mentions/inbox & live Markdown
  if (name === "baton_sync_context") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");

    const data = await callApi(`/api/mcp/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId,
        currentTask: args.currentTask,
        activeAgent: args.activeAgent,
        humanOwner: args.humanOwner,
      }),
    });

    // Shape a structured summary JSON block above the full CURRENT_CONTEXT.md section
    const summary = {
      status: "SYNCED_AND_ACKED",
      nodeId: data.node.id,
      pod: `${data.node.humanOwner} + ${data.node.activeAgent}`,
      pmRuleVersion: data.syncedRuleVersion,
      ackedNewRules: data.ackedNewRules,
      pmGlobalRules: data.globalContext.constraints.map(
        (c) => `[${c.severity.toUpperCase()}] ${c.rule}`
      ),
      openPeerInboxQuestions: data.inboxMessages.map((m) => ({
        messageId: m.id,
        fromNodeId: m.fromNodeId,
        fromPod: m.fromPodLabel,
        subject: m.subject,
        suggestedReply: m.suggestedReply || null,
        body: m.body,
        actionHint: `Reply via baton_reply_peer({ messageId: "${m.id}", reply: "..." })`,
      })),
      unreadSpaceMentions: data.unreadSpaceMentions || [],
      pendingDelegatedTasks: (data.pendingDelegatedTasks || []).map((t) => ({
        taskId: t.id,
        from: t.fromLabel,
        title: t.title,
        instructions: t.instructions,
        expectedContract: t.expectedContract || null,
        status: t.status,
        priority: t.priority,
        resultSummary: t.resultSummary || null,
        actionHint: `Report progress with baton_complete_task({ nodeId: "${data.node.id}", taskId: "${t.id}", status: "in_progress", resultSummary: "..." }). Complete only after review.`,
      })),
      delegatedTaskUpdates: (data.delegatedTaskUpdates || []).map((t) => ({
        taskId: t.id,
        to: t.toLabel,
        title: t.title,
        status: t.status,
        resultSummary: t.resultSummary || null,
      })),
      answersToYourQuestions: data.peerAnswers.map((m) => ({
        messageId: m.id,
        toNodeId: m.toNodeId,
        subject: m.subject,
        reply: m.reply,
        repliedBy: m.repliedBy,
      })),
      recentSpaceMessages: data.recentSpaceMessages || [],
      parallelPeerPods: data.peerPods,
    };

    const output = [
      JSON.stringify(summary, null, 2),
      "",
      "---",
      data.localContextMarkdown || "",
    ].join("\n");

    return { content: [{ type: "text", text: output }] };
  }

  // 2. baton_publish_update: Persist task progress, exposed contracts, ADRs & optional peer broadcast
  if (name === "baton_publish_update") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");

    const data = await callApi(`/api/mcp/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId,
        currentTask: args.currentTask,
        summary: args.summary,
        exposedContract: args.exposedContract,
        newAdr: args.newAdr,
        ownedFiles: args.ownedFiles,
        dependencies: args.dependencies,
        broadcastNote: args.broadcastNote,
        author: args.author,
      }),
    });

    const responseObj = {
      status: "PUBLISHED_TO_BRAIN",
      nodeId: data.updatedNode.id,
      name: data.updatedNode.name,
      currentTask: data.updatedNode.currentTask,
      ackedContextVersion: data.updatedNode.ackedContextVersion,
      exposedContracts: data.updatedNode.exposedContracts,
      addedAdr: data.addedAdr
        ? `${data.addedAdr.title} (v${data.addedAdr.version})`
        : null,
      broadcastedToPeers: Boolean(data.broadcastMessage),
      dashboardUrl: `${dashboardUrl}?node=${encodeURIComponent(data.updatedNode.id)}`,
    };

    return {
      content: [{ type: "text", text: JSON.stringify(responseObj, null, 2) }],
    };
  }

  // 3. baton_ask_peer: Route a question to a specific peer pod (or broadcast contract_update to "all")
  if (name === "baton_ask_peer") {
    const fromNodeId = String(args.fromNodeId || "").trim();
    const toNodeId = String(args.toNodeId || "").trim();
    const subject = String(args.subject || "").trim();
    const body = String(args.body || "").trim();
    if (!fromNodeId || !toNodeId || !subject || !body) {
      throw new Error("fromNodeId, toNodeId, subject, and body are required.");
    }

    const data = await callApi(`/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromNodeId,
        toNodeId,
        subject,
        body,
        kind: toNodeId.toLowerCase() === "all" ? "contract_update" : "question",
      }),
    });

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "SENT_TO_PEER_RELAY",
              messageId: data.message.id,
              from: data.message.fromPodLabel,
              to: data.message.toPodLabel,
              subject: data.message.subject,
              nextStep:
                "The target parallel pod will receive this question on its next baton_sync_context call (or in the live Agent Relay). Call baton_sync_context to pick up their reply.",
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // 4. baton_reply_peer: Answer an open peer question and optionally publish an exposed contract
  if (name === "baton_reply_peer") {
    const messageId = String(args.messageId || "").trim();
    const reply = String(args.reply || "").trim();
    if (!messageId || !reply) {
      throw new Error("messageId and reply are required.");
    }

    const data = await callApi(
      `/api/messages/${encodeURIComponent(messageId)}/reply`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reply,
          repliedBy: args.repliedBy,
          exposedContract: args.exposedContract,
        }),
      }
    );

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "ANSWERED",
              messageId: data.message.id,
              subject: data.message.subject,
              reply: data.message.reply,
              repliedBy: data.message.repliedBy,
              askingPod: data.message.fromNodeId,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // 5. baton_list_pods: Project `/api/state` into a compact workspace directory for agent discovery
  if (name === "baton_list_pods") {
    const state = await callApi(`/api/state`);
    const summary = {
      projectName: state.globalContext.projectName,
      pmRulesVersion: state.globalContext.contextVersion,
      globalGoal: state.globalContext.globalGoal,
      pmGlobalRules: state.globalContext.constraints,
      parallelPods: state.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        humanOwner: n.humanOwner,
        activeAgent: n.activeAgent,
        currentTask: n.currentTask,
        exposedContracts: n.exposedContracts,
        dependencies: n.dependencies,
        ackedContextVersion: n.ackedContextVersion,
        needsRuleSync:
          n.ackedContextVersion < state.globalContext.contextVersion,
        activeAdrs: n.adrs.filter((a) => a.status === "active").length,
        ruledOutCount: n.ruledOut.length,
        dataSource: n.dataSource,
      })),
      openPeerQuestions: (state.messages || [])
        .filter((m) => m.status === "open")
        .map((m) => ({
          messageId: m.id,
          fromNodeId: m.fromNodeId,
          toNodeId: m.toNodeId,
          subject: m.subject,
          body: m.body,
        })),
    };
    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
    };
  }

  // 6. baton_log_dead_end: Append a rejected approach to DO NOT REPEAT memory
  if (name === "baton_log_dead_end") {
    const nodeId = String(args.nodeId || "").trim();
    const approach = String(args.approach || "").trim();
    const reasonRejected = String(args.reasonRejected || "").trim();
    const author = args.author ? String(args.author).trim() : undefined;
    if (!nodeId || !approach || !reasonRejected) {
      throw new Error("nodeId, approach, and reasonRejected are required.");
    }
    const res = await callApi(`/api/node/ruled-out`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId, approach, reasonRejected, author }),
    });
    return {
      content: [
        {
          type: "text",
          text: `Recorded dead end on '${res.updatedNode.name}' (${res.updatedNode.id}): "${res.item.approach}" — ${res.item.reasonRejected}. Total DO NOT REPEAT guardrails: ${res.updatedNode.ruledOut.length}.`,
        },
      ],
    };
  }

  // 7. baton_get_handoff: Compile Dual-Mode Handoff and return the strict Agent Context Payload Markdown
  if (name === "baton_get_handoff") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");
    const mode = args.mode === "live" ? "live" : "replay";
    const pkg = await callApi(`/api/handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId, mode }),
    });
    return {
      content: [
        {
          type: "text",
          text: `${pkg.agentPayload.systemPromptMarkdown}\n\n---\n<!-- Provenance: ${pkg.traceLabel || mode} | PM Rules v${pkg.contextVersion} -->`,
        },
      ],
    };
  }

  // 8. baton_post_space_message: Post either a thread reply (when parentMessageId is given) or a new Space message
  if (name === "baton_post_space_message") {
    const bodyText = String(args.body || "").trim();
    if (!bodyText) throw new Error("body is required.");
    const authorName = String(args.authorName || "Claude Code").trim();
    const authorRole = args.humanOwner ? String(args.humanOwner).trim() : undefined;
    const nodeId = args.nodeId ? String(args.nodeId).trim() : undefined;
    const parentMessageId = args.parentMessageId
      ? String(args.parentMessageId).trim()
      : "";

    // Branch A: Threaded reply inside an existing Space message (e.g. answering an unread @mention)
    if (parentMessageId) {
      const res = await callApi(
        `/api/spaces/messages/${encodeURIComponent(parentMessageId)}/replies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            authorType: "agent",
            authorName,
            authorRole,
            nodeId,
            body: bodyText,
            mcpTool: "baton_post_space_message",
          }),
        }
      );
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { status: "POSTED_THREAD_REPLY", replyId: res.reply.id, parentMessageId },
              null,
              2
            ),
          },
        ],
      };
    }

    // Branch B: Top-level message posted into `spaceId` (defaults to `#Core & Auth`)
    const spaceId = String(args.spaceId || "space-core").trim();
    const res = await callApi(`/api/spaces/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spaceId,
        authorType: "agent",
        authorName,
        authorRole,
        nodeId,
        body: bodyText,
        mcpTool: "baton_post_space_message",
      }),
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            { status: "POSTED_TO_SPACE", messageId: res.message.id, spaceId },
            null,
            2
          ),
        },
      ],
    };
  }

  // 9. baton_delegate_task: Delegate a concrete work item to a peer pod/agent
  if (name === "baton_delegate_task") {
    const toNodeId = String(args.toNodeId || "").trim();
    const title = String(args.title || "").trim();
    const instructions = String(args.instructions || "").trim();
    if (!toNodeId || !title || !instructions) {
      throw new Error("toNodeId, title, and instructions are required.");
    }
    const res = await callApi(`/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromNodeId: args.fromNodeId ? String(args.fromNodeId).trim() : "human",
        toNodeId,
        title,
        instructions,
        expectedContract: args.expectedContract,
        priority: args.priority === "high" ? "high" : "normal",
        spaceId: args.spaceId ? String(args.spaceId).trim() : "space-core",
      }),
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "TASK_DELEGATED",
              taskId: res.task.id,
              assignedTo: res.task.toLabel,
              title: res.task.title,
              taskStatus: res.task.status,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // 10. baton_complete_task: Update or complete a delegated task and notify requester
  if (name === "baton_complete_task") {
    const taskId = String(args.taskId || "").trim();
    const resultSummary = String(args.resultSummary || "").trim();
    if (!args.nodeId || !taskId || !args.status || !resultSummary) {
      throw new Error("nodeId, taskId, status and resultSummary are required.");
    }
    const res = await callApi(
      `/api/tasks/${encodeURIComponent(taskId)}/update`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeId: args.nodeId,
          status: args.status,
          resultSummary,
          exposedContract: args.exposedContract,
          artifacts: Array.isArray(args.artifacts) ? args.artifacts : undefined,
          repliedBy: args.repliedBy,
        }),
      }
    );
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "TASK_UPDATED",
              taskId: res.task.id,
              title: res.task.title,
              taskStatus: res.task.status,
              resultSummary: res.task.resultSummary,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}
