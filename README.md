# CSS Tours — Cinematic Sites of Savannah

A tour booking app for Savannah, GA walking tours. Bookers select a tour, pay via PayPal, and receive email confirmation with real-time capacity tracking and self-service cancellation.

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | React 19, React Router v7 (SSR) |
| Styling | Tailwind CSS v4, shadcn/ui (Base UI) |
| Animations | Motion |
| Backend / DB | Convex |
| Operator auth | Convex Auth (password or magic link) |
| Payments | PayPal Orders v2, JS SDK v6 buttons, webhooks, refunds |
| Email | Resend |
| Validation | Zod v4 |
| Testing | Vitest |
| Deployment | Docker → Fly.io |

## Built Features

- **4-step booking wizard**: date/time picker, guest count, Booker details with optional guest names, and PayPal or guest card buttons on the confirm step. Past start times, closed dates, and dates more than 90 days out can't be booked
- **PayPal checkout integration**: Orders v2 creation, server-side capture, and amount verification
- **PayPal webhook handling** — `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`, `CHECKOUT.PAYMENT-APPROVAL.REVERSED`, `PAYMENT.CAPTURE.REFUNDED`, and `PAYMENT.REFUND.FAILED`; idempotent completion and refund handling
- **Booking management** — private no-login access via hashed tokens, self-cancel up to 24h before tour
- **Refund processing**: PayPal refund on cancellation, with email notification on success or failure
- **Booking Communication** — transactional emails via Resend (booking confirmed, refund issued, cancellation failed)
- **Convex persistence**: `tours`, `checkoutAttempts` (marked `expired` after 30 minutes, not deleted), `bookings`, `operatorRecipients`, and the Convex Auth tables. Every public query and mutation in `convex/*.ts` goes through `serverQuery` or `serverMutation` and requires `CONVEX_SERVER_SECRET`, so only the app server can call them. The exceptions are Convex Auth's public functions in `convex/auth.ts` (`signIn`, `signOut`, `isAuthenticated`) and its HTTP routes in `convex/http.ts`
- **Operator sign-in** — `/admin` requires a Convex Auth session (password or magic link); only allowlisted emails can sign up
- **Operator console**: a Bookings list with recent activity, and a Booking page to cancel, retry a refund, or mark a refund done. Operators also edit tour price, capacity, start times, and meeting point, close dates, and manage Operator email recipients
- **Operator notifications**: emails to each Operator email recipient for new Bookings, Booker cancellations, capacity refunds, and refund failures
- **Security headers**: root middleware sets CSP `frame-ancestors`, HSTS, and related headers, and marks manage, checkout, admin, and PayPal pages `no-store` and `noindex`
- **Design parity** — fonts, color palette, and header/footer matching the marketing site

## Getting Started

```bash
bun install
```

Copy `.env.example` to `.env` and fill in the required values, then:

```bash
bun run dev
```

App available at `http://localhost:5173`.

Set the optional app variable `BUSINESS_EMAIL=cinematicsitesofsavannah@gmail.com` to receive blind copies of Booker confirmation and cancellation emails. The confirmation copy includes the private manage link, so anyone with access to this trusted inbox can cancel the Booking. Leaving it unset sends no business copy. Operator summaries go to the recipients listed at `/admin/notifications`, or to `OPERATOR_EMAIL` while that list is empty, and never include that link.

### Operator sign-in

The operator console at `/admin` uses [Convex Auth](https://labs.convex.dev/auth). Set these on each Convex deployment (`npx convex env set <NAME> <value>`, add `--prod` for production):

| Variable | Value |
|---|---|
| `JWT_PRIVATE_KEY`, `JWKS`, `SITE_URL` | Run `npx @convex-dev/auth` once per deployment to generate them. `SITE_URL` is the app origin, e.g. `http://localhost:5173` |
| `OPERATOR_ALLOWED_EMAILS` | Comma-separated emails allowed to sign up and use `/admin`. Removing an email signs that Operator out on their next request |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Same values as the app. Convex sends the sign-in link and the sign-up code |
| `CONVEX_SERVER_SECRET` | Same value as the app. Without it, the app can't read or write tours, Checkout Attempts or Bookings, and Operator sign-in fails, all with `Unauthorized` |

## Scripts

| Command | Description |
|---|---|
| `bun run dev` | Start dev server with HMR |
| `bun run build` | Production build |
| `bun run typecheck` | TypeScript check |
| `bun run test` | Run tests (vitest) |
| `bun run seed:tours` | Sync Convex tours with `scripts/tour-catalog.ts` through `npx convex run` (add `--prod` for production). Deletes tours not in the catalog unless they are the test tour or have Checkout Attempts or Bookings |
| `bun run seed:test-tour` | Create the $1 test tour (add `--prod` for production). See [Testing production](#testing-production) |

## Deployment

Build and deploy with Docker:

```bash
docker build -t css-tours .
```

CI/CD via GitHub Actions:

- Every pull request runs `bun run typecheck`, `bun run test`, and `bun run build` (`.github/workflows/ci.yml`).
- Every push to `main` runs the same checks, then deploys Convex functions (`npx convex deploy`) and then the app to Fly.io (`.github/workflows/fly-deploy.yml`). A failing check blocks both deploys.
- The deploy needs a production Convex deploy key in the `CONVEX_DEPLOY_KEY` repository secret.

## Testing production

The test tour at `/tour/test-tour` costs $1 per guest and runs through live PayPal, Resend, and webhooks. Only signed-in Operators can see or book it; everyone else gets a 404. Its Bookings show up as "Test tour" in the console and in operator emails.

1. Create it once: `bun run seed:test-tour --prod`.
2. Sign in at `/admin`, then open `/tour/test-tour`.
3. Book a date at least two days out (self-cancel closes 24 hours before), using an email you can read.
4. Check the Booking email and the new-Booking operator email, then cancel from the manage link and check the refund emails.

PayPal returns the percentage fee on a refund but keeps the fixed fee, so each round costs about $0.50.

## Reading the logs

The server writes one JSON line per step of the Booker's journey (`app/lib/log.ts`). Filter Fly logs by an id to follow one Booker: `fly logs | grep '"bookingId":"<id>"'`, or by `checkoutAttemptId` or `paypalOrderId` before a Booking exists. Error lines include PayPal's status code and response body, which has the `issue` and `debug_id`.

| Step | Events |
|---|---|
| Form submitted | `checkout.rejected` (with `reason`), `checkout.start_failed`, or `checkout.started` (PayPal opens) |
| PayPal closed | `checkout.paypal_canceled` |
| PayPal approved | `checkout.capture_requested`, then `checkout.captured` or `checkout.capture_rejected`/`checkout.capture_failed`. `checkout.completion_failed` means PayPal took the payment but the Booking wasn't saved, and the webhook retries it |
| Booking | `booking.created`, or `checkout.finalized` for any other outcome (duplicate, capacity race), then `checkout.success_viewed` |
| Checkout pages | `checkout.page_not_found` when the success or cancel page gets an unknown Checkout Attempt or a bad token |
| Webhooks | `paypal.webhook_received`, `refund.reconciled`, `paypal.webhook_failed`. `paypal.webhook_rejected` means verification failed, often a wrong `PAYPAL_WEBHOOK_ID`. `paypal.webhook_ignored` (with `reason`) means the event lacked the fields the app needs |
| Manage page | `manage.viewed` or `manage.rejected` |
| Cancel | `cancellation.requested` (with the Booker's reason), then `cancellation.rejected` or a refund event |
| Refund | `refund.requested`, `refund.failed`, or `refund.record_failed` (refunded in PayPal but not saved), with `requestedBy` (`booker` or `operator`) for a Booking or `reason: capacity_unavailable` for a Checkout Attempt |
| Operator | `operator.marked_refunded` |
| Email | `email.sent` or `email.failed`. `operator_recipients.failed` means Convex couldn't return the recipient list, so the email went to `OPERATOR_EMAIL` |

These JSON lines never include access tokens, emails, or names. The request log that `react-router-serve` prints does include full URLs, so the `?token=` of manage and checkout links appears in Fly logs. Treat Fly log access as sensitive.

## Domain Language

- **Booker** — the person booking (not "user")
- **Checkout Attempt** — pre-payment record (not "booking")
- **Booking** — confirmed, paid reservation
- **Booking Communication** — email sent to the Booker
- **Operator** — allowlisted staff member who signs in to `/admin`
