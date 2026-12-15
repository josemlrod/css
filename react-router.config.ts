import type { Config } from "@react-router/dev/config";

export default {
  ssr: true,
  future: { v8_middleware: true },
  // Fly ends TLS at its proxy, so the server sees http requests while browsers send an
  // https Origin. React Router rejects form posts on that mismatch unless the host is
  // listed here. Add the final domain before pointing it at the app.
  allowedActionOrigins: ['css-honeyed-waterfall-4659.fly.dev'],
} satisfies Config;
