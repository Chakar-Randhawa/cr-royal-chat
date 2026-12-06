"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { usernameSchema, type UsernameInput } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useUsernameAvailability } from "@/hooks/use-username-availability";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function StepUsername() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [liveUsername, setLiveUsername] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UsernameInput>({
    resolver: zodResolver(usernameSchema),
  });

  const { status: availability, message: availabilityMessage } =
    useUsernameAvailability(liveUsername);

  const { onChange: rhfOnChange, ...usernameField } = register("username");

  async function onSubmit(values: UsernameInput) {
    if (availability !== "available") return;

    setServerError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/auth/claim-username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setServerError(
          data.error === "username_taken"
            ? "That username is already taken."
            : data.error === "not_authenticated"
            ? "Your session expired. Please log in again."
            : "Something went wrong. Please try again."
        );
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setServerError("Network error. Please check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const showValidIcon = availability === "available";
  const showInvalidIcon = availability === "taken" || availability === "invalid";
  const showSpinner = availability === "checking";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="animate-slide-up space-y-5">
      <div className="space-y-2">
        <Label htmlFor="username">Choose a username</Label>
        <div className="relative">
          <Input
            id="username"
            type="text"
            autoComplete="username"
            placeholder="royal_username"
            className="pr-10"
            {...usernameField}
            onChange={(e) => {
              rhfOnChange(e);
              setLiveUsername(e.target.value);
            }}
          />
          <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
            {showSpinner && (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            )}
            {showValidIcon && (
              <CheckCircle2 className="h-4 w-4 animate-fade-in text-emerald-400" />
            )}
            {showInvalidIcon && (
              <XCircle className="h-4 w-4 animate-fade-in text-red-500" />
            )}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          3–20 characters. Letters, numbers, and underscores only. This is what other
          people will see — never your phone number.
        </p>

        {errors.username && (
          <p className="text-xs text-destructive">{errors.username.message}</p>
        )}
        {!errors.username && availabilityMessage && (
          <p
            className={cn(
              "text-xs",
              availability === "available" && "text-emerald-400",
              (availability === "taken" || availability === "invalid") &&
                "text-red-500",
              (availability === "error" || availability === "checking") &&
                "text-muted-foreground"
            )}
          >
            {availabilityMessage}
          </p>
        )}
      </div>

      {serverError && <p className="text-sm text-destructive">{serverError}</p>}

      <Button
        type="submit"
        className="w-full"
        disabled={isSubmitting || availability !== "available"}
      >
        {isSubmitting ? "Finishing up…" : "Enter CR Royal Chat"}
      </Button>
    </form>
  );
}
