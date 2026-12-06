import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { sendPushNotification } from "@/lib/push/server";

const MAX_BODY_PREVIEW_LENGTH = 120;

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export async function POST(request: NextRequest) {
  const configuredSecret = process.env.NOTIFICATION_WEBHOOK_SECRET;
  const providedSecret = request.headers.get("x-webhook-secret");

  // The pg_net trigger is the only caller of this route — a missing
  // or mismatched secret means this wasn't actually invoked by our
  // own database, so reject before touching anything else.
  if (!configuredSecret || providedSecret !== configuredSecret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const roomId = typeof body?.roomId === "string" ? body.roomId : null;
  const senderId = typeof body?.senderId === "string" ? body.senderId : null;
  const content = typeof body?.content === "string" ? body.content : "";
  const hasMedia = body?.hasMedia === true;
  const parentId = typeof body?.parentId === "string" ? body.parentId : null;

  if (!roomId || !senderId) {
    return NextResponse.json({ error: "validation_error" }, { status: 400 });
  }

  // Thread replies notify differently in a future phase (targeted at
  // thread participants specifically) — for now, only top-level
  // messages trigger a push, matching what actually shows in the main
  // channel and room list.
  if (parentId) {
    return NextResponse.json({ ok: true, skipped: "thread_reply" }, { status: 200 });
  }

  const admin = createAdminSupabaseClient();

  const [{ data: sender }, { data: participants }] = await Promise.all([
    admin.from("profiles").select("username").eq("id", senderId).single(),
    admin.from("room_participants").select("user_id").eq("room_id", roomId).neq("user_id", senderId),
  ]);

  if (!sender || !participants || participants.length === 0) {
    return NextResponse.json({ ok: true, skipped: "no_recipients" }, { status: 200 });
  }

  const recipientIds = participants.map((p) => p.user_id);

  const [{ data: subscriptions }, { data: mutedSettings }] = await Promise.all([
    admin
      .from("user_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth_key")
      .in("user_id", recipientIds),
    admin
      .from("room_settings")
      .select("user_id")
      .eq("room_id", roomId)
      .eq("is_muted", true)
      .in("user_id", recipientIds),
  ]);

  const mutedUserIds = new Set((mutedSettings ?? []).map((r) => r.user_id));
  const activeSubscriptions = (subscriptions ?? []).filter((sub) => !mutedUserIds.has(sub.user_id));

  if (activeSubscriptions.length === 0) {
    return NextResponse.json(
      { ok: true, skipped: subscriptions && subscriptions.length > 0 ? "muted" : "no_subscriptions" },
      { status: 200 }
    );
  }

  const notificationBody = hasMedia
    ? content
      ? `📎 ${truncate(content, MAX_BODY_PREVIEW_LENGTH)}`
      : "📎 Sent an attachment"
    : truncate(content, MAX_BODY_PREVIEW_LENGTH);

  const expiredSubscriptionIds: string[] = [];

  await Promise.all(
    activeSubscriptions.map(async (sub) => {
      const result = await sendPushNotification(
        { endpoint: sub.endpoint, p256dh: sub.p256dh, authKey: sub.auth_key },
        {
          title: `@${sender.username}`,
          body: notificationBody,
          roomId,
          tag: `room-${roomId}`,
        }
      );

      if (result.status === "expired") {
        expiredSubscriptionIds.push(sub.id);
      }
    })
  );

  if (expiredSubscriptionIds.length > 0) {
    await admin.from("user_subscriptions").delete().in("id", expiredSubscriptionIds);
  }

  return NextResponse.json(
    { ok: true, sent: activeSubscriptions.length - expiredSubscriptionIds.length },
    { status: 200 }
  );
}
