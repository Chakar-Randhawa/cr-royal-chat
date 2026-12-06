import { RegistrationFlow } from "@/components/auth/registration-flow";

export default function RegisterPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">CR Royal Chat</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Create your private, premium account.
          </p>
        </div>
        <RegistrationFlow />
      </div>
    </main>
  );
}
