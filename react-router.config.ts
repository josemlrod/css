import type { Config } from "@react-router/dev/config";

export default {
  // Config options...
  // Server-side render by default, to enable SPA mode set this to `false`
  ssr: true,
  // Lets /admin check the Operator session once, before any of its loaders or actions run.
  future: { v8_middleware: true },
  // Fly ends TLS at its proxy, so the server sees http requests while browsers send an
  // https Origin. React Router rejects form posts on that mismatch unless the host is
  // listed here. Add the final domain before pointing it at the app.
  allowedActionOrigins: ['css-honeyed-waterfall-4659.fly.dev'],
} satisfies Config;
