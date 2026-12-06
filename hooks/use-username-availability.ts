"use client";

import { useEffect, useRef, useState } from "react";
import { usernameSchema } from "@/lib/validations";
import type { UsernameCheckReason } from "@/app/api/auth/validate-username/route";

export type UsernameAvailabilityStatus =
  | "idle"
  | "checking"
  | "available"
  | "taken"
  | "invalid"
  | "error";

interface UsernameAvailabilityResult {
  status: UsernameAvailabilityStatus;
  message: string | null;
}

const DEBOUNCE_MS = 300;

const REASON_MESSAGES: Record<UsernameCheckReason, string | null> = {
  available: "Username is available",
  invalid_format: "3-20 characters: letters, numbers, underscores",
  reserved: "This username is reserved",
  taken: "Username is already taken",
  unauthenticated: "Please restart registration",
  rate_limited: "Too many checks — slow down a moment",
};

/**
 * Debounces username input by 300ms, cancels stale in-flight
 * requests via AbortController, and never calls the network for
 * input that already fails local format validation.
 */
export function useUsernameAvailability(username: string): UsernameAvailabilityResult {
  const [status, setStatus] = useState<UsernameAvailabilityStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();

    if (!username) {
      setStatus("idle");
      setMessage(null);
      return;
    }

    const localCheck = usernameSchema.safeParse({ username });
    if (!localCheck.success) {
      setStatus("invalid");
      setMessage(localCheck.error.issues[0]?.message ?? "Invalid username");
      return;
    }

    setStatus("checking");
    setMessage(null);

    const controller = new AbortController();
    abortRef.current = controller;

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/auth/validate-username?username=${encodeURIComponent(username)}`,
          { signal: controller.signal }
        );
        const data = (await res.json()) as {
          available: boolean;
          reason: UsernameCheckReason;
        };

        if (controller.signal.aborted) return;

        setStatus(data.available ? "available" : data.reason === "invalid_format" ? "invalid" : "taken");
        setMessage(REASON_MESSAGES[data.reason]);
      } catch (err) {
        if (controller.signal.aborted) return;
        setStatus("error");
        setMessage("Couldn't check availability — try again");
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [username]);

  return { status, message };
}
