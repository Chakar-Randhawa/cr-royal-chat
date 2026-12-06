import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { generateBusinessReply, type ConversationTurn } from "@/lib/ai/client";

const HISTORY_MESSAGE_COUNT = 12;
const DEFAULT_SYSTEM_PROMPT =
  "You are a helpful, concise assistant automatically replying on behalf of a business owner who is currently away. " +
  "Keep replies brief, friendly, and professional. Do not make promises, commitments, or price quotes on the owner's behalf " +
  "beyond what's clearly stated in your instructions. If you don't have enough information to help, say the owner will " +
  "follow up personally soon.";

export async function POST(request: NextRequest) {
  const configuredSecret = process.env.AI_WEBHOOK_SECRET;
  const providedSecret = request.headers.get("x-ai-webhook-secret");

  if (!configuredSecret || providedSecret !== configuredSecret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const messageId = typeof body?.messageId === "string" ? body.messageId : null;
  const roomId = typeof body?.roomId === "string" ? body.roomId : null;
  const senderId = typeof body?.senderId === "string" ? body.senderId : null;
  const recipientId = typeof body?.recipientId === "string" ? body.recipientId : null;

  if (!messageId || !roomId || !senderId || !recipientId) {
    return NextResponse.json({ error: "validation_error" }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();

  // Claim the idempotency ledger row FIRST, before doing anything
  // else. pg_net's delivery is at-least-once, so this webhook can
  // legitimately be invoked twice for the same message — the unique
  // constraint on triggered_by_message_id means only one of two
  // concurrent claims can win; the loser exits immediately rather
  // than generating (and paying for, and sending) a duplicate reply.
  const { error: claimError } = await admin
    .from("ai_business_replies")
    .insert({ room_id: roomId, triggered_by_message_id: messageId });

  if (claimError) {
    const alreadyClaimed = claimError.code === "23505"; // unique_violation
    return NextResponse.json(
      { ok: true, skipped: alreadyClaimed ? "already_handled" : "claim_failed" },
      { status: 200 }
    );
  }

  // Per-recipient rate limit — caps both API spend and reply volume
  // if a sender fires off many rapid messages while the recipient is
  // away. The claim above already happened, so this message won't be
  // retried by the trigger; a rate-limited message simply gets no
  // auto-reply rather than an error.
  const { data: withinLimit } = await admin.rpc("check_rate_limit", {
    p_bucket: "ai_business_reply",
    p_identifier: recipientId,
    p_max_attempts: 20,
    p_window: "1 hour",
  });

  if (!withinLimit) {
    return NextResponse.json({ ok: true, skipped: "rate_limited" }, { status: 200 });
  }

  const { data: triggeringMessage } = await admin
    .from("messages")
    .select("content, is_encrypted")
    .eq("id", messageId)
    .single();

  // E2EE means exactly what it says: the server never has the
  // session key, so an encrypted message is as unreadable to our own
  // AI feature as it is to anyone else who isn't a party to that
  // Secret Chat session. There's no code path here that could decrypt
  // it even if we wanted to — this isn't a policy choice, it's the
  // actual consequence of the Phase 8 key exchange never touching the
  // server.
  if (!triggeringMessage || triggeringMessage.is_encrypted) {
    return NextResponse.json({ ok: true, skipped: "encrypted_message" }, { status: 200 });
  }

  const [{ data: recipient }, { data: sender }, { data: historyRows }] = await Promise.all([
    admin
      .from("profiles")
      .select("username, ai_business_mode_enabled, ai_business_context")
      .eq("id", recipientId)
      .single(),
    admin.from("profiles").select("username").eq("id", senderId).single(),
    admin
      .from("messages")
      .select("sender_id, content, is_encrypted, is_ai_generated")
      .eq("room_id", roomId)
      .is("parent_id", null)
      .order("created_at", { ascending: false })
      .limit(HISTORY_MESSAGE_COUNT),
  ]);

  // Re-check the toggle server-side at dispatch time, not just at
  // trigger time — it could have been switched off in the gap between
  // the trigger firing and this route running.
  if (!recipient || !recipient.ai_business_mode_enabled || !sender) {
    return NextResponse.json({ ok: true, skipped: "business_mode_disabled" }, { status: 200 });
  }

  const history: ConversationTurn[] = (historyRows ?? [])
    .filter((row) => !row.is_encrypted) // same reasoning as above, applied to context too
    .reverse()
    .map((row) => ({
      role: row.sender_id === recipientId ? "assistant" : "user",
      content: row.content,
    }));

  const systemPrompt = [
    recipient.ai_business_context?.trim() || DEFAULT_SYSTEM_PROMPT,
    `You are replying as @${recipient.username}. The person you're replying to is @${sender.username}.`,
  ].join("\n\n");

  let replyText: string;
  try {
    replyText = await generateBusinessReply({ systemPrompt, history });
  } catch {
    // Generation failure (provider outage, timeout, malformed
    // response) — leave the ledger row claimed with no
    // reply_message_id so this exact message is never retried
    // (avoiding a duplicate if the underlying issue was transient and
    // a naive retry-everything approach were added later), and exit
    // cleanly rather than surfacing a 500 to pg_net.
    return NextResponse.json({ ok: true, skipped: "generation_failed" }, { status: 200 });
  }

  const { data: replyMessage, error: insertError } = await admin
    .from("messages")
    .insert({
      room_id: roomId,
      sender_id: recipientId,
      content: replyText,
      is_ai_generated: true,
    })
    .select("id")
    .single();

  if (insertError || !replyMessage) {
    return NextResponse.json({ ok: true, skipped: "insert_failed" }, { status: 200 });
  }

  await admin
    .from("ai_business_replies")
    .update({ reply_message_id: replyMessage.id })
    .eq("triggered_by_message_id", messageId);

  return NextResponse.json({ ok: true, replyMessageId: replyMessage.id }, { status: 200 });
}
