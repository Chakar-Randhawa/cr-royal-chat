"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export interface QuickReply {
  id: string;
  shortcutTrigger: string;
  responseText: string;
}

export function useQuickReplies(): { quickReplies: QuickReply[]; isLoading: boolean } {
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    async function load() {
      const { data, error } = await supabase
        .from("quick_replies")
        .select("id, shortcut_trigger, response_text")
        .order("shortcut_trigger", { ascending: true });

      if (cancelled) return;
      if (!error && data) {
        setQuickReplies(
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
  }, []);

  return { quickReplies, isLoading };
}

export function filterQuickReplies(quickReplies: QuickReply[], query: string): QuickReply[] {
  const normalized = query.toLowerCase();
  return quickReplies
    .filter((qr) => qr.shortcutTrigger.toLowerCase().startsWith(normalized))
    .slice(0, 6);
}
