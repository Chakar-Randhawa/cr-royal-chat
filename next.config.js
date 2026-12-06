/** @type {import('next').NextConfig} */

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(self), display-capture=(self)",
  },
  // Cross-origin isolation, applied deliberately incompletely — see
  // the note below on why Cross-Origin-Embedder-Policy is NOT set.
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin",
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-origin",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co https://res.cloudinary.com",
      "media-src 'self' blob: https://*.supabase.co https://res.cloudinary.com",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://get.geojs.io https://rtc.live.cloudflare.com wss://*.ably.io https://*.ably.io wss://*.ably-realtime.com https://*.ably-realtime.com https://*.pusher.com wss://*.pusher.com stun:stun.l.google.com:19302 stun:stun1.l.google.com:19302 turn:*.metered.ca turns:*.metered.ca turn:global.turn.twilio.com turns:global.turn.twilio.com",
      "font-src 'self'",
      "worker-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests",
    ].join("; "),
  },
];

// NOTE on cross-origin isolation: Cross-Origin-Opener-Policy and
// Cross-Origin-Resource-Policy (both "same-origin") are set above.
// Cross-Origin-Embedder-Policy is deliberately NOT set to
// "require-corp" — that would additionally require every cross-origin
// resource this app loads (chat/story images and video from Supabase
// Storage) to carry a matching Cross-Origin-Resource-Policy header
// FROM SUPABASE'S SIDE, which this project doesn't control and can't
// guarantee. Shipping strict COEP here would silently break image/
// video loading for anyone whose Storage responses don't happen to
// include that header — a worse outcome than the isolation gain COEP
// would provide for an app that isn't using SharedArrayBuffer or
// other COEP-gated APIs in the first place.
//
// AI Business Mode's OpenAI/Groq calls happen entirely server-side
// (app/api/ai/respond), so they don't touch this CSP at all — CSP
// only governs requests the *browser* makes, and the browser never
// talks to the AI provider directly.

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "res.cloudinary.com" },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

module.exports = nextConfig;
