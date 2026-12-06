"use client";

import { useState } from "react";
import { StepCredentials } from "./step-credentials";
import { StepDemographics } from "./step-demographics";
import { StepOtp } from "./step-otp";
import { StepUsername } from "./step-username";
import { cn } from "@/lib/utils";

type Step = 1 | 2 | 3 | 4;

export function RegistrationFlow() {
  const [step, setStep] = useState<Step>(1);
  const [registrationToken, setRegistrationToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-2xl shadow-black/40 sm:p-8">
      <div className="mb-8 flex items-center gap-2">
        {[1, 2, 3, 4].map((s) => (
          <div
            key={s}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              s <= step ? "bg-primary" : "bg-muted"
            )}
          />
        ))}
      </div>

      {step === 1 && (
        <StepCredentials
          onSuccess={({ registrationToken: token, email: submittedEmail }) => {
            setRegistrationToken(token);
            setEmail(submittedEmail);
            setStep(2);
          }}
        />
      )}

      {step === 2 && registrationToken && (
        <StepDemographics
          registrationToken={registrationToken}
          onSuccess={() => setStep(3)}
          onBack={() => setStep(1)}
        />
      )}

      {step === 3 && registrationToken && email && (
        <StepOtp
          registrationToken={registrationToken}
          email={email}
          onSuccess={() => setStep(4)}
          onBack={() => setStep(2)}
        />
      )}

      {step === 4 && <StepUsername />}
    </div>
  );
}
