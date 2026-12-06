"use client";

import { useState } from "react";
import { Bot, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const CONTEXT_MAX_LENGTH = 1000;

export function AiBusinessModeForm({
  initialEnabled,
  initialContext,
}: {
  initialEnabled: boolean;
  initialContext: string | null;
}) {
  const supabase = createClient();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [context, setContext] = useState(initialContext ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  async function persist(nextEnabled: boolean, nextContext: string) {
    setIsSaving(true);
    setError(null);

    const { error: rpcError } = await supabase.rpc("update_ai_business_settings", {
      p_enabled: nextEnabled,
      p_context: nextContext.trim() || null,
    });

    setIsSaving(false);

    if (rpcError) {
      setError("Could not save. Please try again.");
      return;
    }

    setSavedAt(Date.now());
  }

  function handleToggle() {
    const next = !enabled;
    setEnabled(next);
    void persist(next, context);
  }

  function handleContextBlur() {
    void persist(enabled, context);
  }

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <Bot className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <h2 className="text-sm font-semibold">AI Business Agent</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              When you&rsquo;re away or offline, automatically reply to new messages using AI.
              Replies are always labeled &ldquo;AI auto-reply&rdquo; — never sent as if you
              typed them yourself. Secret Chat messages are never seen by the AI.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={handleToggle}
          disabled={isSaving}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
            enabled ? "bg-primary" : "bg-secondary"
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
              enabled ? "translate-x-[22px]" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="space-y-1.5">
          <label htmlFor="ai-context" className="text-xs font-medium text-muted-foreground">
            Custom instructions (optional)
          </label>
          <textarea
            id="ai-context"
            value={context}
            onChange={(e) => setContext(e.target.value.slice(0, CONTEXT_MAX_LENGTH))}
            onBlur={handleContextBlur}
            rows={3}
            placeholder="e.g. I run a small bakery. Mention our opening hours (9am-5pm) and that custom orders need 48 hours notice."
            className="w-full resize-none rounded-md border border-input bg-secondary px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p className="text-right text-xs text-muted-foreground">
            {context.length}/{CONTEXT_MAX_LENGTH}
          </p>
        </div>
      )}

      <div className="flex h-4 items-center gap-1.5 text-xs">
        {isSaving && (
          <span className="flex items-center gap-1 text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" />
            Saving…
          </span>
        )}
        {!isSaving && savedAt && <span className="text-emerald-400">Saved</span>}
        {error && <span className="text-destructive">{error}</span>}
      </div>
    </div>
  );
}
