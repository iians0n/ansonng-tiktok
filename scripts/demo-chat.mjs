import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';

const roles = ['Implementer', 'Reviewer'];

// Keep room text readable in a terminal, including multiline assistant replies.
const printable = (text) => stripVTControlCharacters(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

export async function runDemoChat({ origin, input = process.stdin, output = process.stdout, signal }) {
  const endpoint = new URL('/api/team', origin);
  async function room(body) {
    const timeout = AbortSignal.timeout(10_000);
    const response = await fetch(endpoint, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await response.json();
    if (!response.ok) {
      throw Object.assign(new Error(data.error || `Team room returned HTTP ${response.status}.`), {
        status: response.status,
      });
    }
    return data;
  }

  for (const name of roles) await room({ action: 'join', team: 'Demo room', name });
  output.write('Implementer and Reviewer joined the same room. You type for both roles.\n');
  output.write('Type a message as Implementer. /switch changes roles and reads the room. /quit ends the demo.\n');

  const lines = createInterface({
    input, output, signal,
    terminal: Boolean(input.isTTY && output.isTTY),
    crlfDelay: Infinity,
  });
  let sender = 0;
  let pending;
  function prompt() {
    if (lines.terminal) {
      lines.setPrompt(`${roles[sender]}> `);
      lines.prompt();
    }
  }

  try {
    prompt();
    for await (const line of lines) {
      const text = line.trim();
      if (text === '/quit' || signal?.aborted) break;
      if (text === '/switch') {
        sender = 1 - sender;
        output.write(`You now type as ${roles[sender]}.\n`);
        try {
          const { messages } = await room();
          const latest = messages.findLast((message) => message.role === 'human');
          output.write(latest
            ? `Latest room message from ${printable(latest.author)}: ${printable(latest.body)}\n`
            : 'The room has no messages from teammates yet.\n');
        } catch (err) {
          if (signal?.aborted) break;
          output.write(`Could not read the room (${printable(err.message)}).\n`);
        }
      } else if (text === '/retry' && !pending) {
        output.write('There is no pending message to retry.\n');
      } else if (pending && text !== '/retry') {
        output.write('Use /retry to check the pending message, or /quit to leave.\n');
      } else if (text) {
        pending ??= {
          name: roles[sender], reader: roles[1 - sender], message: text, requestId: randomUUID(),
        };
        try {
          if (!pending.userMessageId) {
            const { name, message, requestId } = pending;
            const result = await room({ action: 'chat', name, message, requestId, mode: 'replay' });
            pending.userMessageId = result.userMessageId;
            pending.replyMessageId = result.replyMessageId;
          }
          // Read the same view a second browser gets, independently of the POST response.
          const { messages } = await room();
          const delivered = messages.find((m) =>
            m.id === pending.userMessageId && m.role === 'human' && m.author === pending.name
          );
          if (delivered) {
            output.write(`${pending.reader} sees ${pending.name}: ${printable(delivered.body)}\n`);
          } else {
            output.write('The room accepted the message. Its recent history could not confirm the recipient view.\n');
          }
          const reply = messages.find((m) => m.id === pending.replyMessageId && m.role === 'brain');
          if (reply) output.write(`Baton (local deterministic reply): ${printable(reply.body)}\n`);
          pending = undefined;
        } catch (err) {
          if (signal?.aborted) break;
          if (!pending.userMessageId && err.status >= 400 && err.status < 500 && ![408, 429].includes(err.status)) {
            output.write(`Message rejected: ${printable(err.message)}\n`);
            pending = undefined;
          } else {
            output.write(`Could not confirm delivery (${printable(err.message)}). Type /retry to check the same message.\n`);
          }
        }
      }
      prompt();
    }
  } finally {
    lines.close();
  }
}
