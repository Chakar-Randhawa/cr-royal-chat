"use client";

import { useSyncExternalStore } from "react";

const RELATIVE_TIME_BREAKPOINT_PX = 640; // Tailwind's `sm` — matches mobile-vs-desktop elsewhere in this app

let currentWidth = typeof window !== "undefined" ? window.innerWidth : 1024;
const subscribers = new Set<() => void>();
let resizeListenerAttached = false;

function handleResize() {
  currentWidth = window.innerWidth;
  for (const notify of subscribers) notify();
}

function subscribe(callback: () => void): () => void {
  subscribers.add(callback);
  if (!resizeListenerAttached && typeof window !== "undefined") {
    window.addEventListener("resize", handleResize);
    resizeListenerAttached = true;
  }
  return () => {
    subscribers.delete(callback);
  };
}

function getSnapshot(): number {
  return currentWidth;
}

function getServerSnapshot(): number {
  return 1024; // Assume desktop width during SSR — corrected on hydration.
}

export function useViewportWidth(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useIsNarrowViewport(): boolean {
  return useViewportWidth() < RELATIVE_TIME_BREAKPOINT_PX;
}
