"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { demographicsSchema, type DemographicsInput } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState } from "react";

interface StepDemographicsProps {
  registrationToken: string;
  onSuccess: () => void;
  onBack: () => void;
}

export function StepDemographics({
  registrationToken,
  onSuccess,
  onBack,
}: StepDemographicsProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DemographicsInput>({
    resolver: zodResolver(demographicsSchema),
  });

  async function onSubmit(values: DemographicsInput) {
    setServerError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/auth/set-dob", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-registration-token": registrationToken,
        },
        body: JSON.stringify(values),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setServerError(
          data.error === "invalid_or_expired_token"
            ? "Your session expired. Please start over."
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

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="animate-slide-up space-y-5">
      <div className="space-y-2">
        <Label htmlFor="dateOfBirth">Date of birth</Label>
        <Input id="dateOfBirth" type="date" {...register("dateOfBirth")} />
        {errors.dateOfBirth && (
          <p className="text-xs text-destructive">{errors.dateOfBirth.message}</p>
        )}
      </div>

      {serverError && <p className="text-sm text-destructive">{serverError}</p>}

      <div className="flex gap-3">
        <Button type="button" variant="outline" onClick={onBack} className="flex-1">
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : "Next"}
        </Button>
      </div>
    </form>
  );
}
