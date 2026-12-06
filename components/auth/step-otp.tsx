"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { otpSchema, type OtpInput } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEffect, useState } from "react";

interface StepOtpProps {
  registrationToken: string;
  email: string;
  onSuccess: () => void;
  onBack: () => void;
}

const RESEND_COOLDOWN_SECONDS = 45;

export function StepOtp({ registrationToken, email, onSuccess, onBack }: StepOtpProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OtpInput>({
    resolver: zodResolver(otpSchema),
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => s - 1), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function onSubmit(values: OtpInput) {
    setServerError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-registration-token": registrationToken,
        },
        body: JSON.stringify({ ...values, email }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setServerError(
          data.error === "invalid_otp"
            ? "That code is incorrect or has expired."
            : "Something went wrong. Please try again."
        );
        return;
      }

      onSuccess();
    } catch {
      setServerError("Network error. Please check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0) return;
    setServerError(null);

    try {
      const res = await fetch("/api/auth/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setServerError(data.message ?? "Could not resend code. Try again shortly.");
        return;
      }

      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch {
      setServerError("Network error while resending the code.");
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="animate-slide-up space-y-5">
      <div className="space-y-2">
        <Label htmlFor="code">Verification code</Label>
        <p className="text-xs text-muted-foreground">
          We sent a 6-digit code to {email}.
        </p>
        <Input
          id="code"
          type="text"
          inputMode="numeric"
          maxLength={6}
          autoComplete="one-time-code"
          placeholder="000000"
          className="tracking-[0.5em] text-center text-lg"
          {...register("code")}
        />
        {errors.code && <p className="text-xs text-destructive">{errors.code.message}</p>}
      </div>

      <button
        type="button"
        onClick={handleResend}
        disabled={cooldown > 0}
        className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-50"
      >
        {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
      </button>

      {serverError && <p className="text-sm text-destructive">{serverError}</p>}

      <div className="flex gap-3">
        <Button type="button" variant="outline" onClick={onBack} className="flex-1">
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={isSubmitting}>
          {isSubmitting ? "Verifying…" : "Next"}
        </Button>
      </div>
    </form>
  );
}
