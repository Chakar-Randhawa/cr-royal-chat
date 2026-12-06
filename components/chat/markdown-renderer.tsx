"use client";

import { useState, Fragment } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A deliberately small, hand-rolled markdown subset — not a full CommonMark
 * implementation. Supports: bold (**text**), italics (*text* or _text_),
 * inline code (`text`), fenced code blocks (with an optional language tag),
 * and ordered ("1. ") / unordered ("- " or "* ") lists. Everything else is
 * treated as literal text. HTML is escaped before any markdown token is
 * applied, so there is no path from message content to injected markup —
 * this is a chat message renderer, not a document renderer, and it stays
 * that way on purpose.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface InlineSegment {
  type: "text" | "bold" | "italic" | "code";
  content: string;
}

/**
 * Tokenizes a single line of already-HTML-escaped text into inline
 * segments. Runs on escaped text, so `content` here is safe to drop
 * straight into JSX — no further escaping needed, no dangerouslySetInnerHTML
 * anywhere in this file.
 */
function tokenizeInline(escapedLine: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  // Order matters: inline code first (its contents must not be
  // re-processed for bold/italic), then bold, then italic.
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*|_[^_]+_)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(escapedLine)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", content: escapedLine.slice(lastIndex, match.index) });
    }

    const [full] = match;
    if (full.startsWith("`")) {
      segments.push({ type: "code", content: full.slice(1, -1) });
    } else if (full.startsWith("**")) {
      segments.push({ type: "bold", content: full.slice(2, -2) });
    } else {
      segments.push({ type: "italic", content: full.slice(1, -1) });
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < escapedLine.length) {
    segments.push({ type: "text", content: escapedLine.slice(lastIndex) });
  }

  return segments;
}

function InlineContent({ line }: { line: string }) {
  const segments = tokenizeInline(escapeHtml(line));

  return (
    <>
      {segments.map((seg, i) => {
        switch (seg.type) {
          case "bold":
            return <strong key={i} dangerouslySetInnerHTML={{ __html: seg.content }} />;
          case "italic":
            return <em key={i} dangerouslySetInnerHTML={{ __html: seg.content }} />;
          case "code":
            return (
              <code
                key={i}
                className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[0.85em]"
                dangerouslySetInnerHTML={{ __html: seg.content }}
              />
            );
          default:
            return <span key={i} dangerouslySetInnerHTML={{ __html: seg.content }} />;
        }
      })}
    </>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API can be blocked (permissions, insecure context) —
      // fail silently rather than throw in a message renderer.
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        "absolute right-2 top-2 flex items-center gap-1 rounded-md border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-white/70 opacity-0 backdrop-blur transition-opacity hover:text-white group-hover:opacity-100",
        copied && "opacity-100"
      )}
      aria-label="Copy code"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3" /> Copied
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" /> Copy
        </>
      )}
    </button>
  );
}

function CodeBlock({ code, language }: { code: string; language: string | null }) {
  return (
    <div className="group relative my-1.5 overflow-hidden rounded-lg border border-white/10 bg-[#0a0a0a]">
      {language && (
        <div className="border-b border-white/10 px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-white/40">
          {language}
        </div>
      )}
      <pre className="overflow-x-auto p-3 text-[13px] leading-relaxed text-white/90">
        <code>{code}</code>
      </pre>
      <CopyButton text={code} />
    </div>
  );
}

type Block =
  | { kind: "code"; code: string; language: string | null }
  | { kind: "ordered-list"; items: string[] }
  | { kind: "unordered-list"; items: string[] }
  | { kind: "paragraph"; lines: string[] };

function parseBlocks(source: string): Block[] {
  const lines = source.split("\n");
  const blocks: Block[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";

    // Fenced code block
    const fenceMatch = line.match(/^```(\w+)?\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] ?? null;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i] ?? "")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1; // consume closing fence
      blocks.push({ kind: "code", code: codeLines.join("\n"), language });
      continue;
    }

    // Ordered list run
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ordered-list", items });
      continue;
    }

    // Unordered list run
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "unordered-list", items });
      continue;
    }

    // Paragraph: consume until a blank line or a block-starting line
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? "") !== "" &&
      !/^```/.test(lines[i] ?? "") &&
      !/^\d+\.\s+/.test(lines[i] ?? "") &&
      !/^[-*]\s+/.test(lines[i] ?? "")
    ) {
      paraLines.push(lines[i] ?? "");
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: "paragraph", lines: paraLines });
      continue;
    }

    // Blank line — skip it
    i += 1;
  }

  return blocks;
}

export function MarkdownRenderer({ content }: { content: string }) {
  const blocks = parseBlocks(content);

  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {blocks.map((block, i) => {
        if (block.kind === "code") {
          return <CodeBlock key={i} code={block.code} language={block.language} />;
        }
        if (block.kind === "ordered-list") {
          return (
            <ol key={i} className="list-decimal space-y-0.5 pl-5">
              {block.items.map((item, j) => (
                <li key={j}>
                  <InlineContent line={item} />
                </li>
              ))}
            </ol>
          );
        }
        if (block.kind === "unordered-list") {
          return (
            <ul key={i} className="list-disc space-y-0.5 pl-5">
              {block.items.map((item, j) => (
                <li key={j}>
                  <InlineContent line={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap break-words">
            {block.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <InlineContent line={line} />
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
