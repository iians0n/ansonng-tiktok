"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Check, ChevronDown, Copy, Link2, X } from "lucide-react";
import styles from "./ConnectMcpDialog.module.css";

const STARTER = "Use Baton to catch me up. What changed, who is blocked, and what should I do next?";

export function ConnectMcpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState("");
  const [mounted, setMounted] = useState(false);
  const dialog = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [copyError, setCopyError] = useState("");
  const mcpUrl = typeof window === "undefined" ? "/api/mcp" : `${window.location.origin}/api/mcp`;
  const mcpConfig = JSON.stringify({ mcpServers: { baton: { url: mcpUrl } } }, null, 2);
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(mcpUrl);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open || !mounted) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCopied("");
    setCopyError("");
    const root = dialog.current;
    const close = root?.querySelector<HTMLButtonElement>("[data-dialog-close]");
    close?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      } else if (event.key === "Tab" && root) {
        const items = Array.from(root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
        ));
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (event.shiftKey && document.activeElement === root) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        } else if (!event.shiftKey && document.activeElement === root) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      previousFocus.current?.focus();
    };
  }, [open, mounted]);

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setCopyError("");
      window.setTimeout(() => setCopied(""), 1800);
    } catch {
      setCopied("");
      setCopyError("Clipboard access is unavailable. Select and copy the text instead.");
    }
  };

  if (!open || !mounted) return null;
  return createPortal(
    <div className={styles.modalBackdrop} onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section ref={dialog} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="mcp-title" tabIndex={-1}>
        <div className={styles.modalTop}>
          <span className={styles.modalIcon}><Link2 size={17} /></span>
          <button type="button" data-dialog-close className={styles.closeButton} onClick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        </div>
        <h2 id="mcp-title">Connect MCP</h2>
        <p className={styles.modalIntro}>Connect your assistant to this workspace to read updates and share handoffs in Baton Brain.</p>
        {copyError && <p role="status" className={styles.authNote}>{copyError}</p>}
        <div className={styles.step}>
          <span>1</span><div>
            <strong>Copy the server URL</strong>
            <div className={styles.urlCopy}><code>{mcpUrl}</code>
              <button onClick={() => void copy(mcpUrl, "url")}>
                {copied === "url" ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied === "url" ? "Copied" : "Copy URL"}</span>
              </button>
            </div>
          </div>
        </div>
        <div className={styles.step}>
          <span>2</span><div>
            <strong>Add a remote MCP server in your assistant</strong>
            <p>Paste the URL and choose Streamable HTTP. {isLocal ? "This address only works on this computer." : "For a protected workspace, enter the passcode in the Bearer token field."}</p>
          </div>
        </div>
        <div className={styles.promptCard}>
          <div><strong>Try this as your first message</strong><p>Ask in your connected assistant.</p></div>
          <button onClick={() => void copy(STARTER, "prompt")}>
            {copied === "prompt" ? <Check size={14} /> : <Copy size={14} />} {copied === "prompt" ? "Copied" : "Copy starter prompt"}
          </button>
          <code>{STARTER}</code>
        </div>
        <details className={styles.advanced}>
          <summary>Manual configuration <ChevronDown size={15} /></summary>
          <p className={styles.authNote}>If your server requires a Bearer token, set it in your MCP client’s Authorization header settings. Never put secrets in a URL.</p>
          <pre>{mcpConfig}</pre>
          <button className={styles.copyConfig} onClick={() => void copy(mcpConfig, "config")}>
            {copied === "config" ? <Check size={14} /> : <Copy size={14} />} {copied === "config" ? "Copied" : "Copy configuration"}
          </button>
        </details>
        <div className={styles.modalFooter}><span>Need the full guide?</span><a href="/docs">Read MCP setup docs <ArrowUpRight size={12} /></a></div>
      </section>
    </div>,
    document.body,
  );
}
