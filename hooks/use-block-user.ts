"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function useBlockUser(selfUserId: string, otherUserId: string) {
  const supabase = createClient();
  const [isBlocked, setIsBlocked] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data } = await supabase
        .from("blocked_users")
        .select("blocked_id")
        .eq("blocker_id", selfUserId)
        .eq("blocked_id", otherUserId)
        .maybeSingle();

      if (!cancelled) {
        setIsBlocked(Boolean(data));
        setIsLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [selfUserId, otherUserId, supabase]);

  const block = useCallback(async () => {
    setIsBlocked(true);
    const { error } = await supabase
      .from("blocked_users")
      .insert({ blocker_id: selfUserId, blocked_id: otherUserId });
    if (error) setIsBlocked(false);
  }, [selfUserId, otherUserId, supabase]);

  const unblock = useCallback(async () => {
    setIsBlocked(false);
    const { error } = await supabase
      .from("blocked_users")
      .delete()
      .eq("blocker_id", selfUserId)
      .eq("blocked_id", otherUserId);
    if (error) setIsBlocked(true);
  }, [selfUserId, otherUserId, supabase]);

  return { isBlocked, isLoading, block, unblock };
}
