import Link from "next/link";
import { ArrowRight, ArrowDown, Check, FileText, MessageCircleQuestion, Route, Terminal, Zap } from "lucide-react";
import tools from "../../cli/tools.json";
import schema from "../../data/doc.synced.v2.schema.json";

const chapters = [
  ["overview", "The idea"], ["walkthrough", "Try a handoff"], ["architecture", "How it works"],
  ["setup", "Optional folder setup"], ["mcp", "MCP tools"], ["api", "HTTP example"],
  ["troubleshooting", "Troubleshooting"],
];

function Code({children}: {children: string}) {
  return <pre className="overflow-x-auto rounded-xl bg-[#18181b] p-4 font-mono text-[13px] leading-6 text-[#f4f4f5]">{children}</pre>;
}

function Chapter({index, children}: {index: number; children: React.ReactNode}) {
  const [id, title] = chapters[index];
  return <section id={id} className="scroll-mt-24 space-y-4 border-t border-zinc-200 py-9">
    <h2 className="flex items-center gap-3 text-2xl font-semibold tracking-tight text-zinc-950">
      <span className="font-mono text-sm text-zinc-500">0{index+1}</span>{title}
    </h2>{children}
  </section>;
}

export function DocsPage() {
  return <div className="h-dvh overflow-auto bg-white text-zinc-700">
    <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-5">
        <Link href="/" className="flex items-center gap-2 font-bold text-zinc-950">
          <Zap size={26} className="rounded-lg bg-zinc-950 p-1 text-white"/> Baton
          <span className="ml-1 border-l border-zinc-200 pl-3 font-normal text-zinc-600">Guide</span>
        </Link>
        <div className="flex items-center gap-2">

          <Link href="/dashboard" className="rounded-lg bg-zinc-950 px-3 py-2 text-sm font-medium text-white">Open workspace</Link>
        </div>
      </div>
    </header>
    <main className="mx-auto grid max-w-5xl grid-cols-1 gap-5 px-5 py-8 md:grid-cols-[190px_minmax(0,1fr)] md:gap-12 md:py-14">
      <nav aria-label="Guide chapters" className="flex flex-wrap content-start gap-1 self-start text-sm md:sticky md:top-24 md:flex-col">
        {chapters.map(([id,title],i) => <a key={id} href={"#"+id} className="rounded-lg px-2 py-2 hover:bg-zinc-100"><span className="mr-2 font-mono text-xs text-zinc-500">0{i+1}</span>{title}</a>)}
      </nav>
      <article className="min-w-0 text-[15px] leading-7 [overflow-wrap:anywhere]">
        <h1 className="mb-3 text-4xl font-semibold tracking-tight text-zinc-950 sm:text-5xl">From question to handoff</h1>
        <p className="mb-7 text-sm leading-6 text-zinc-600">Start in the <Link href="/dashboard" className="font-medium text-zinc-950 underline">workspace</Link> to browse the Baton interface, click <strong>Add AI Agent</strong> to copy a 1-line MCP command, or choose <Link href="/dashboard?connect=1" className="font-medium text-zinc-950 underline">Connect MCP</Link>. You do not need <code>baton init</code> — your AI agent edits your repo locally, pushes to Git, and updates Baton over <code>/api/mcp</code>.</p>
        <Chapter index={0}>
          <p>What does the next developer need to know before editing a file? Baton collects the service boundary, decisions, unresolved questions and assigned work in one place. Start with a short human brief, then give the same context to a coding agent as Markdown.</p>
          <div className="grid gap-3 sm:grid-cols-3">{[
            ["Pod", "One owner, an agent and their part of the codebase."],
            ["Space", "A channel for messages and threaded discussion."],
            ["Handoff", "A snapshot of what is decided, what is open and what to do next."],
          ].map(([title,text])=><div key={title} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4"><h3 className="font-semibold text-zinc-950">{title}</h3>{text}</div>)}</div>
        </Chapter>
        <Chapter index={1}>
          <p>From the Baton checkout with Node.js 22, run the commands below. Open the URL the terminal prints. It starts a disposable five-pod workspace on this computer. No API keys or external agents are needed.</p>
          <Code>{"npm ci\nnpm run demo"}</Code>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
            <h3 className="flex items-center gap-2 font-semibold text-zinc-950"><MessageCircleQuestion size={17}/> Telemetry is waiting on Sync Engine</h3>
            <p>Is <code>tenantRegion</code> a string on the event itself? Is <code>revisionNum</code> an integer? Check the sample producer schema below.</p>
            <Code>{JSON.stringify(schema.properties, null, 2)}</Code>
          </div>
          <ol className="ml-5 list-decimal space-y-3">
            <li>In <strong>Context &amp; Handoff</strong>, find <strong>Needs your answer</strong>. Inspect the sample schema. The event and the authentication token use different field names.</li>
            <li>Use <strong>Reply to question</strong> to record your answer. If you need more information, choose <strong>Request evidence</strong> to draft a message and keep the question open.</li>
            <li>Switch to <strong>Agent Context Payload</strong>. Look for your reply and the event publisher’s filename. Download the Markdown and compare it to the human brief.</li>
          </ol>
          <p className="flex gap-2 text-sm text-emerald-800"><Check className="mt-1 shrink-0" size={16}/> Success means one question closed, both views updated and the answer is in the exported file. Stop the sample with Ctrl+C.</p>
        </Chapter>
        <Chapter index={2}>
          <p>The server stores coordination data in SQLite. Git still holds the code. Each handoff uses a single database snapshot.</p>
          <div className="rounded-xl border border-zinc-200 p-4 text-center text-sm font-medium text-zinc-900">
            Dashboard · CLI · MCP client
            <ArrowDown size={16} className="mx-auto my-2 text-zinc-400"/>
            <div className="rounded-lg bg-zinc-100 p-2">HTTP routes → SQLite records → revision check</div>
            <ArrowDown size={16} className="mx-auto my-2 text-zinc-400"/>
            <div className="grid grid-cols-2 gap-2"><span className="rounded-lg bg-blue-50 p-2">Human brief</span><span className="rounded-lg bg-blue-50 p-2">Agent Markdown</span></div>
          </div>
          <p><strong>Chat, questions and tasks have different effects.</strong> A mention asks a pod to join a thread. A peer question needs a direct answer. A delegated task can hold an unverified report until someone reviews the work and explicitly accepts it.</p>
          <p><strong>Check the source label.</strong> Local synthesis reads current records. A file match shows what was found on disk. A live model response is generated text. Check the actual change or test result before accepting work.</p>
        </Chapter>
        <Chapter index={3}>
          <p><strong>Skip this if your AI agent already edits locally and pushes to Git.</strong> Connecting via <code>/api/mcp</code> (the <strong>AI Agent (1-Copy)</strong> tab in the dashboard) is all you need to chat, register your pod, and share handoffs. Only run <code>baton init</code> if you explicitly want automatic repo hooks (<code>CLAUDE.md</code>, <code>AGENTS.md</code>, <code>.claude/</code>), one-time code metadata harvesting, or local-only disk browsing.</p>
          <p>Stop the demo and start a persistent server in the checkout. This creates or reuses <code>data/baton.db</code>. Use a disposable project for a first connection.</p>
          <Code>{"npm run dev"}</Code>
          <p>In a second terminal in the same checkout, replace the example path. These first commands show the snapshot and planned edits without registering the pod.</p>
          <Code>{'repo="/absolute/path/to/example"\nnpm run baton -- init "$repo" --dry-run\nnpm run baton -- init "$repo" --plan'}</Code>
          <p>After reviewing both outputs, register the pod. This sends the snapshot to your server and writes local context and settings. Add <code>--no-agent-files</code> to skip agent-specific files. Keep any required <code>BATON_TOKEN</code> in the client environment.</p>
          <Code>{'npm run baton -- init "$repo" --url http://127.0.0.1:3000'}</Code>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-2">
            <h3 className="font-semibold text-zinc-950">Interactive mode &amp; agent hooks</h3>
            <p className="text-sm text-zinc-700">Open the <strong>Interactive CLI &amp; Hooks</strong> tab inside <strong>Add AI Agent</strong> in <code>/dashboard</code>, or run <code>baton connect .</code> from your target repo after <code>npm link</code>. On first run it installs native hooks (<code>.claude/settings.json</code>, <code>.codex/hooks.json</code>, <code>.gemini/settings.json</code>) and opens the interactive prompt. Keep <code>BATON_TOKEN</code> exported in your shell environment (for example <code>~/.zshrc</code>) so hooks authenticate automatically.</p>
            <Code>{'export BATON_TOKEN="<your-passcode>"\nbaton connect . --url https://your-baton-host --agent claude'}</Code>
            <p className="text-sm text-zinc-700">Interactive commands: <code>/agents</code>, <code>/claude</code>, <code>/codex</code>, <code>/gemini</code>, <code>/auth status</code>, <code>/pending</code>, <code>yes</code> / <code>skip</code>, <code>/say &lt;msg&gt;</code>, <code>/brain &lt;question&gt;</code>, and <code>/quit</code>.</p>
          </div>
        </Chapter>
        <Chapter index={4}>
          <p>The local Model Context Protocol adapter exposes {tools.length} tools. Expand one to inspect its arguments. The server’s internal agent planner uses a smaller set. Start a client with <code>npm run --silent mcp</code> or print the configuration with <code>npm run baton -- mcp-config</code>.</p>
          <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200">
            {tools.map(tool => <details key={tool.name} className="px-4 py-3">
              <summary className="cursor-pointer font-mono text-sm font-semibold text-zinc-950">{tool.name}</summary>
              <p className="my-3">{tool.description}</p>
              <p className="my-2 text-sm"><strong>Required</strong> · {tool.inputSchema.required?.join(", ") || "None"}</p>
              <Code>{JSON.stringify(tool.inputSchema.properties, null, 2)}</Code>
            </details>)}
          </div>
        </Chapter>
        <Chapter index={5}>
          <p>A read of <code>/api/context/sync-engine</code> leaves the rules acknowledgement alone. A sync acknowledges them. To see the compiled brief on a seeded workspace, set <code>BASE</code> to the server origin, without the dashboard path.</p>
          <Code>{'curl -sS "$BASE/api/handoff" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"nodeId":"sync-engine","mode":"replay"}\''}</Code>
          <p>The response includes <code>humanBrief</code>, <code>agentPayload.systemPromptMarkdown</code>, <code>openQuestions</code>, <code>assignments</code> and the revision used. Export again if the workspace changes.</p>
        </Chapter>
        <Chapter index={6}>
          {[
            [Terminal, "The app fails to start", "Use Node.js 22 and run npm ci again after changing Node versions. SQLite uses a native module."],
            [Route, "A mention reaches the wrong place", "Use a unique pod ID like @sync-engine. Several pods may share the same agent label."],
            [FileText, "The sample question is gone", "It may already be answered. Restart npm run demo and open the new URL. Resetting a shared workspace replaces its data."],
          ].map(([Icon,title,body]) => <div key={String(title)} className="flex items-start gap-3"><Icon size={18} className="mt-1 shrink-0"/><div><h3 className="font-semibold text-zinc-950">{String(title)}</h3><p>{String(body)}</p></div></div>)}
        </Chapter>
        <a href="#overview" className="text-sm font-medium underline">Back to the overview</a>
      </article>
    </main>
  </div>;
}
