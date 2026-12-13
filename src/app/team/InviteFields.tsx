"use client";

import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import styles from "./team.module.css";

export default function InviteFields({ command, url }: { command: string; url?: string }) {
  const [copied, setCopied] = useState("");
  const [hint, setHint] = useState("");
  const commandField = useRef<HTMLTextAreaElement>(null);
  const linkField = useRef<HTMLInputElement>(null);

  async function copy(kind: "command" | "link", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setHint(`Copied ${kind}.`);
    } catch {
      const field = kind === "link" ? linkField.current : commandField.current;
      field?.focus();
      field?.select();
      setHint("Text selected. Use your device’s copy command.");
    }
  }

  return (
    <>
      <div className={styles.inviteField}>
        <div>
          <label htmlFor="member-command">Terminal command</label>
          <button type="button" onClick={() => void copy("command", command)}>
            {copied === "command" ? <Check size={14} /> : <Copy size={14} />} Copy command
          </button>
        </div>
        <textarea id="member-command" ref={commandField} readOnly spellCheck={false} rows={3} value={command} />
        <small>Paste into Bash or zsh with Node.js 22 or later.</small>
      </div>
      {url && (
        <div className={styles.inviteField}>
          <div>
            <label htmlFor="member-link">Private join link</label>
            <button type="button" onClick={() => void copy("link", url)}>
              {copied === "link" ? <Check size={14} /> : <Copy size={14} />} Copy link
            </button>
          </div>
          <input id="member-link" ref={linkField} readOnly spellCheck={false} value={url} />
        </div>
      )}
      {hint && <p role="status">{hint}</p>}
    </>
  );
}
