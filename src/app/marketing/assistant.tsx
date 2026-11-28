"use client";

import { useRef, useState } from "react";
import { IconCheck, IconExternal } from "@/components/icons";
import { Button, ErrorBox } from "@/components/ui";

/**
 * The copy → ChatGPT/Claude → paste-back steps shared by the SEO blog and Social pages.
 * Uses the team's own ChatGPT or Claude subscription in a new tab; nothing is sent to a paid API.
 */

const field = "w-full rounded-xl bg-surface-2 p-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon";

export function CopyPrompt({ prompt, label = "Copy prompt" }: { prompt: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      // Older browsers: fall back to a hidden textarea.
      const t = document.createElement("textarea");
      t.value = prompt;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" onClick={copy}>
        {copied ? <IconCheck className="size-4" /> : null}
        {copied ? "Copied" : label}
      </Button>
      <a href="https://chatgpt.com/" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium ring-1 ring-inset ring-line-strong hover:bg-surface-2">
        Open ChatGPT <IconExternal className="size-3.5" />
      </a>
      <a href="https://claude.ai/new" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium ring-1 ring-inset ring-line-strong hover:bg-surface-2">
        Open Claude <IconExternal className="size-3.5" />
      </a>
    </div>
  );
}

export function PromptPreview({ prompt }: { prompt: string }) {
  return (
    <details className="text-xs text-fg-muted">
      <summary className="cursor-pointer">See the prompt</summary>
      <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-3 font-mono text-[11px] leading-relaxed">{prompt}</pre>
    </details>
  );
}

export function PasteAnswer({ onSubmit, button = "Show preview", placeholder }: { onSubmit: (text: string) => Promise<void>; button?: string; placeholder?: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSubmit(text);
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        spellCheck={false}
        placeholder={placeholder ?? "Paste the whole answer from ChatGPT or Claude here (the code box with { … })"}
        className={`${field} font-mono text-xs`}
      />
      {error && <ErrorBox message={error} />}
      <Button variant="primary" onClick={submit} loading={busy} disabled={!text.trim()}>
        {button}
      </Button>
    </div>
  );
}

/** Any image → JPEG data URL, max 2048px on the long side (Instagram only accepts JPEG). */
export async function toJpegDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This file isn't an image the browser can open. Use JPEG, PNG or WebP.");
  });
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

export function ImageUpload({ onUpload, label = "Upload image" }: { onUpload: (dataUrl: string) => Promise<void>; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await onUpload(await toJpegDataUrl(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <div className="space-y-2">
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      <Button size="sm" variant="secondary" onClick={() => input.current?.click()} loading={busy}>
        {label}
      </Button>
      {error && <ErrorBox message={error} />}
    </div>
  );
}

export function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${done ? "bg-green/15 text-green" : "bg-neon/10 text-neon"}`}>
        {done ? <IconCheck className="size-4" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pb-1">
        <div className="pt-1 text-sm font-medium">{title}</div>
        {children}
      </div>
    </div>
  );
}
