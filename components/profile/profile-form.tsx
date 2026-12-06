"use client";

import { useFormState, useFormStatus } from "react-dom";
import { useEffect, useState } from "react";
import { Lock, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ProfileAvatar } from "@/components/profile/avatar";
import { updateProfileSettings, initialProfileUpdateState } from "@/app/dashboard/profile/actions";
import { cn } from "@/lib/utils";

interface ProfileFormProps {
  username: string;
  displayEmail: string;
  initialBio: string;
  initialAvatarColor: string;
}

const AVATAR_COLOR_SWATCHES = [
  "#7C3AED", // violet (default)
  "#EC4899", // pink
  "#06B6D4", // cyan
  "#10B981", // emerald
  "#F59E0B", // amber
  "#EF4444", // red
  "#3B82F6", // blue
  "#8B5CF6", // purple
];

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Saving…" : "Save changes"}
    </Button>
  );
}

export function ProfileForm({
  username,
  displayEmail,
  initialBio,
  initialAvatarColor,
}: ProfileFormProps) {
  const [state, formAction] = useFormState(updateProfileSettings, initialProfileUpdateState);
  const [avatarColor, setAvatarColor] = useState(initialAvatarColor);
  const [bio, setBio] = useState(initialBio);

  useEffect(() => {
    if (state.status === "success") {
      const timeout = setTimeout(() => {
        // Clear the success message after a few seconds so it doesn't
        // linger stale if the user edits again without submitting.
      }, 4000);
      return () => clearTimeout(timeout);
    }
  }, [state.status]);

  return (
    <div className="space-y-8">
      {/* Locked identity section */}
      <section className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-center gap-4">
          <ProfileAvatar username={username} color={avatarColor} size="lg" />
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-lg font-semibold">@{username}</h2>
              <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <Mail className="h-3.5 w-3.5" />
              {displayEmail}
            </div>
          </div>
        </div>
        <p className="mt-4 flex items-start gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Your username and email are locked for account security and can&rsquo;t be
          changed from this screen. Your phone number is never shown to anyone.
        </p>
      </section>

      {/* Editable settings */}
      <form action={formAction} className="space-y-6 rounded-xl border border-border bg-card p-6">
        <div className="space-y-2">
          <Label htmlFor="avatarColor">Avatar color</Label>
          <input type="hidden" name="avatarColor" value={avatarColor} />
          <div className="flex flex-wrap gap-2">
            {AVATAR_COLOR_SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setAvatarColor(color)}
                className={cn(
                  "h-8 w-8 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-110",
                  avatarColor === color && "ring-2 ring-foreground"
                )}
                style={{ backgroundColor: color }}
                aria-label={`Use color ${color}`}
                aria-pressed={avatarColor === color}
              />
            ))}
          </div>
          {state.fieldErrors?.avatarColor && (
            <p className="text-xs text-destructive">{state.fieldErrors.avatarColor[0]}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="bio">Status / bio</Label>
          <textarea
            id="bio"
            name="bio"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={160}
            rows={3}
            placeholder="Tell people a little about yourself…"
            className="w-full resize-none rounded-md border border-input bg-secondary px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex items-center justify-between">
            {state.fieldErrors?.bio ? (
              <p className="text-xs text-destructive">{state.fieldErrors.bio[0]}</p>
            ) : (
              <span />
            )}
            <span className="text-xs text-muted-foreground">{bio.length}/160</span>
          </div>
        </div>

        {state.status === "error" && state.message && (
          <p className="text-sm text-destructive">{state.message}</p>
        )}
        {state.status === "success" && state.message && (
          <p className="text-sm text-emerald-400">{state.message}</p>
        )}

        <SaveButton />
      </form>
    </div>
  );
}
