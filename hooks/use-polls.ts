"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export interface PollData {
  id: string;
  roomId: string;
  createdBy: string;
  question: string;
  options: string[];
  votesByOption: number[];
  selfVoteIndex: number | null;
  totalVotes: number;
}

export function usePolls(roomId: string, selfUserId: string) {
  const supabase = createClient();
  const [polls, setPolls] = useState<Record<string, PollData>>({});

  const loadPoll = useCallback(
    async (pollId: string) => {
      const [{ data: poll }, { data: votes }] = await Promise.all([
        supabase.from("polls").select("id, room_id, created_by, question, options").eq("id", pollId).single(),
        supabase.from("poll_votes").select("user_id, option_index").eq("poll_id", pollId),
      ]);

      if (!poll) return;

      const options = poll.options as unknown as string[];
      const votesByOption = new Array(options.length).fill(0) as number[];
      let selfVoteIndex: number | null = null;

      for (const vote of votes ?? []) {
        if (vote.option_index >= 0 && vote.option_index < options.length) {
          votesByOption[vote.option_index] = (votesByOption[vote.option_index] ?? 0) + 1;
        }
        if (vote.user_id === selfUserId) selfVoteIndex = vote.option_index;
      }

      setPolls((prev) => ({
        ...prev,
        [pollId]: {
          id: poll.id,
          roomId: poll.room_id,
          createdBy: poll.created_by,
          question: poll.question,
          options,
          votesByOption,
          selfVoteIndex,
          totalVotes: votes?.length ?? 0,
        },
      }));
    },
    [selfUserId, supabase]
  );

  useEffect(() => {
    const channel = supabase
      .channel(`polls:room:${roomId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "poll_votes", filter: `room_id=eq.${roomId}` },
        (payload) => {
          const pollId =
            (payload.new as { poll_id?: string })?.poll_id ?? (payload.old as { poll_id?: string })?.poll_id;
          if (pollId) void loadPoll(pollId);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, supabase, loadPoll]);

  const createPoll = useCallback(
    async (question: string, options: string[]): Promise<string | null> => {
      const { data, error } = await supabase
        .from("polls")
        .insert({ room_id: roomId, created_by: selfUserId, question, options })
        .select("id")
        .single();

      if (error || !data) return null;
      return data.id;
    },
    [roomId, selfUserId, supabase]
  );

  const vote = useCallback(
    async (pollId: string, optionIndex: number) => {
      const current = polls[pollId];
      if (current?.selfVoteIndex === optionIndex) {
        // Tapping your own current choice again retracts it.
        await supabase.from("poll_votes").delete().eq("poll_id", pollId).eq("user_id", selfUserId);
        return;
      }
      // Changing vote: retract then insert, since there's no update
      // policy (see migration) — simpler to reason about than an
      // UPDATE that has to re-validate option bounds itself.
      await supabase.from("poll_votes").delete().eq("poll_id", pollId).eq("user_id", selfUserId);
      await supabase.from("poll_votes").insert({
        poll_id: pollId,
        room_id: roomId,
        user_id: selfUserId,
        option_index: optionIndex,
      });
      await loadPoll(pollId);
    },
    [polls, roomId, selfUserId, supabase, loadPoll]
  );

  return { polls, loadPoll, createPoll, vote };
}
