import type { MiddlewareFunction } from 'react-router';

// Pages that show one person's data or take a secret token in the URL.
const PRIVATE_PATH = /^\/(manage|checkout|admin|paypal)(\/|\.data|$)/;

// Runs as root middleware, so the headers reach pages, `.data` requests, and resource routes.
export const securityHeaders: MiddlewareFunction<Response> = async ({ request }, next) => {
  const response = await next();
  const { headers } = response;

  // Nothing the app renders may be framed, which blocks clickjacking the Operator's refund buttons. The
  // policy has no script-src: React Router's inline scripts would need a nonce first.
  headers.set(
    'Content-Security-Policy',
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  );
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (PRIVATE_PATH.test(new URL(request.url).pathname)) {
    // `same-origin`, not `no-referrer`: the latter turns the Origin header of a plain
    // form POST into `null`, which React Router's action Origin check would reject.
    headers.set('Referrer-Policy', 'same-origin');
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return response;
};
