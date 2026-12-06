"use client";

import { useEffect } from "react";

const SW_URL = "/sw.js";

export function PwaRegistry() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    // Defer registration until after the window has fully loaded so it
    // never competes with hydration or first-paint work for the main
    // thread — a slow/late service worker registration is invisible to
    // the user, but a blocked hydration is not.
    function register() {
      navigator.serviceWorker
        .register(SW_URL)
        .then((registration) => {
          // If a new service worker is waiting (a fresh deploy), let it
          // take over on the next navigation rather than forcing an
          // immediate reload that could interrupt an in-progress chat.
          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                // A new version is ready — it activates automatically
                // on the next full navigation (see sw.js clients.claim).
              }
            });
          });
        })
        .catch(() => {
          // Registration failures (unsupported browser, blocked by an
          // extension, private-browsing restrictions) degrade to the
          // app working exactly as it does today, just without offline
          // support or push — never a hard failure.
        });
    }

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);

  return null;
}
