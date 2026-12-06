"use client";

import { Bell, BellOff, BellRing, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePushSubscription } from "@/hooks/use-push-subscription";

export function NotificationToggle() {
  const { state, subscribe, unsubscribe } = usePushSubscription();

  if (state === "unsupported") return null;

  if (state === "loading") {
    return (
      <Button variant="outline" size="sm" disabled className="gap-1.5">
        <Loader2 className="h-4 w-4 animate-spin" />
      </Button>
    );
  }

  if (state === "denied") {
    return (
      <Button variant="outline" size="sm" disabled className="gap-1.5" title="Notifications blocked in browser settings">
        <BellOff className="h-4 w-4" />
        <span className="hidden sm:inline">Blocked</span>
      </Button>
    );
  }

  if (state === "subscribed") {
    return (
      <Button variant="outline" size="sm" onClick={() => void unsubscribe()} className="gap-1.5">
        <BellRing className="h-4 w-4 text-primary" />
        <span className="hidden sm:inline">Notifications on</span>
      </Button>
    );
  }

  return (
    <Button variant="outline" size="sm" onClick={() => void subscribe()} className="gap-1.5">
      <Bell className="h-4 w-4" />
      <span className="hidden sm:inline">Enable notifications</span>
    </Button>
  );
}
