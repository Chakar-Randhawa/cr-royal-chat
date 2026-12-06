"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import type { QuickReply } from "@/hooks/use-quick-replies";

export function QuickReplyManager({ selfUserId }: { selfUserId: string }) {
  const supabase = createClient();
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [shortcut, setShortcut] = useState("");
  const [responseText, setResponseText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data, error: fetchError } = await supabase
        .from("quick_replies")
        .select("id, shortcut_trigger, response_text")
        .order("shortcut_trigger", { ascending: true });

      if (cancelled) return;
      if (!fetchError && data) {
        setReplies(
          data.map((row) => ({
            id: row.id,
            shortcutTrigger: row.shortcut_trigger,
            responseText: row.response_text,
          }))
        );
      }
      setIsLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanedShortcut = shortcut.trim().replace(/^\//, "");
    const cleanedResponse = responseText.trim();

    if (!/^[a-zA-Z0-9_-]{1,24}$/.test(cleanedShortcut)) {
      setError("Shortcut must be 1-24 letters, numbers, underscores, or hyphens.");
      return;
    }
    if (!cleanedResponse) {
      setError("Response text is required.");
      return;
    }

    setIsSubmitting(true);
    const { data, error: insertError } = await supabase
      .from("quick_replies")
      .insert({ user_id: selfUserId, shortcut_trigger: cleanedShortcut, response_text: cleanedResponse })
      .select("id, shortcut_trigger, response_text")
      .single();
    setIsSubmitting(false);

    if (insertError || !data) {
      setError(
        insertError?.message.includes("duplicate")
          ? "You already have a shortcut with that name."
          : "Could not save. Please try again."
      );
      return;
    }

    setReplies((prev) =>
      [...prev, { id: data.id, shortcutTrigger: data.shortcut_trigger, responseText: data.response_text }].sort(
        (a, b) => a.shortcutTrigger.localeCompare(b.shortcutTrigger)
      )
    );
    setShortcut("");
    setResponseText("");
  }

  async function handleDelete(id: string) {
    setReplies((prev) => prev.filter((r) => r.id !== id));
    const { error: deleteError } = await supabase.from("quick_replies").delete().eq("id", id);
    if (deleteError) {
      // Reload on failure rather than trying to reconstruct the row.
      const { data } = await supabase
        .from("quick_replies")
        .select("id, shortcut_trigger, response_text")
        .order("shortcut_trigger", { ascending: true });
      if (data) {
        setReplies(
          data.map((row) => ({
            id: row.id,
            shortcutTrigger: row.shortcut_trigger,
            responseText: row.response_text,
          }))
        );
      }
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-xl border border-border bg-card p-6"
      >
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">New shortcut</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
          <div className="space-y-1.5">
            <Label htmlFor="shortcut">Shortcut</Label>
            <Input
              id="shortcut"
              value={shortcut}
              onChange={(e) => setShortcut(e.target.value)}
              placeholder="thanks"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="responseText">Response text</Label>
            <Input
              id="responseText"
              value={responseText}
              onChange={(e) => setResponseText(e.target.value)}
              placeholder="Thank you so much, I'll get back to you shortly!"
            />
          </div>
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        <Button type="submit" size="sm" disabled={isSubmitting} className="gap-1.5">
          <Plus className="h-4 w-4" />
          {isSubmitting ? "Saving…" : "Add shortcut"}
        </Button>
      </form>

      <div className="rounded-xl border border-border bg-card p-6">
        <h2 className="mb-3 text-sm font-semibold">Your shortcuts</h2>

        {isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : replies.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No shortcuts yet. Add one above, then type &ldquo;/{"{shortcut}"}&rdquo; in any chat.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {replies.map((reply) => (
              <li key={reply.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <span className="rounded bg-primary/20 px-1.5 py-0.5 font-mono text-xs text-primary">
                    /{reply.shortcutTrigger}
                  </span>
                  <p className="mt-1 truncate text-sm text-muted-foreground">
                    {reply.responseText}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(reply.id)}
                  className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-destructive"
                  aria-label={`Delete /${reply.shortcutTrigger}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
