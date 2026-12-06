import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types/database.types";

/**
 * Server-side Supabase client bound to the request's cookies.
 * Runs with the anon key + the caller's JWT, so RLS policies apply
 * exactly as they would for the browser client. Use this everywhere
 * except the one Admin client below.
 */
export function createServerSupabaseClient() {
  const cookieStore = cookies();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY environment variables."
    );
  }

  return createServerClient<Database>(url, anonKey, {
    cookies: {
      get(name: string) {
        return cookieStore.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        try {
          cookieStore.set({ name, value, ...options });
        } catch {
          // Called from a Server Component during render — the
          // middleware refreshes the session instead, so this is safe
          // to swallow.
        }
      },
      remove(name: string, options: CookieOptions) {
        try {
          cookieStore.set({ name, value: "", ...options });
        } catch {
          // Same as above.
        }
      },
    },
  });
}

/**
 * Service-role client. Bypasses RLS entirely — this must NEVER be
 * imported into any file that ships to the browser bundle. Restricted
 * to Route Handlers that need the private.rate_limit_events gateway or
 * other privileged operations (e.g. account deletion cleanup).
 */
export function createAdminSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables."
    );
  }

  return createServerClient<Database>(url, serviceRoleKey, {
    cookies: {
      get() {
        return undefined;
      },
      set() {
        /* no-op: admin client is not session-bound */
      },
      remove() {
        /* no-op */
      },
    },
  });
}
