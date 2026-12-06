"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export interface Label {
  id: string;
  name: string;
  colorHex: string;
}

const DEFAULT_LABEL_COLORS = [
  "#7C3AED",
  "#EC4899",
  "#06B6D4",
  "#10B981",
  "#F59E0B",
  "#EF4444",
];

export function useLabels(selfUserId: string) {
  const [labels, setLabels] = useState<Label[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const supabase = createClient();

  const refresh = useCallback(async () => {
    const { data, error } = await supabase
      .from("labels")
      .select("id, name, color_hex")
      .order("created_at", { ascending: true });

    if (!error && data) {
      setLabels(data.map((row) => ({ id: row.id, name: row.name, colorHex: row.color_hex })));
    }
    setIsLoading(false);
  }, [supabase]);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createLabel = useCallback(
    async (name: string): Promise<{ error: string | null }> => {
      const trimmed = name.trim();
      if (!trimmed) return { error: "Name is required" };

      const color =
        DEFAULT_LABEL_COLORS[labels.length % DEFAULT_LABEL_COLORS.length] ?? "#7C3AED";

      const { data, error } = await supabase
        .from("labels")
        .insert({ user_id: selfUserId, name: trimmed, color_hex: color })
        .select("id, name, color_hex")
        .single();

      if (error || !data) {
        return { error: error?.message.includes("duplicate") ? "You already have that label" : "Could not create label" };
      }

      setLabels((prev) => [...prev, { id: data.id, name: data.name, colorHex: data.color_hex }]);
      return { error: null };
    },
    [labels.length, selfUserId, supabase]
  );

  const deleteLabel = useCallback(
    async (labelId: string) => {
      const { error } = await supabase.from("labels").delete().eq("id", labelId);
      if (!error) {
        setLabels((prev) => prev.filter((l) => l.id !== labelId));
      }
    },
    [supabase]
  );

  return { labels, isLoading, createLabel, deleteLabel, refresh };
}
