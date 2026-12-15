# Production readiness

Work to finish before Bookers arrive from the WordPress site. Bookers click a hard-coded tour link on WordPress, land on `/tour/:tourId`, and book through the stepper.

Last reviewed: 2026-09-23. At that point `bun run typecheck` passed and `bun test` passed (69 tests).

Line numbers drift as code changes. Each item also names the function or component so it can be found again.

Each item links to its GitHub issue (all labeled `launch`). Tick items off as PRs land.

## Blockers

### 1. Lock down Convex functions (#59)

- [x] Done

Every Convex function is a public `query` or `mutation`. The Convex URL also ships in the client bundle because `app/root.tsx` (`App`, around line 55) creates a `ConvexReactClient` that nothing uses. Anyone can read the URL from devtools and call:

- `tours:seedTours` (`convex/tours.ts`) to reprice or delete tours
- `bookings:createBooking` to fill slots with fake Bookings
- `checkoutAttempts:createCheckoutAttempt` followed by `completeCheckoutAttempt` with a made-up PayPal order ID, which creates a "paid" Booking with no payment
- `bookings:getBookingById` to read a Booker's name and email

Fix:

- Delete unused functions: `createBooking`, `updateBooking`, `getBookingById`, `getBookingWithTour`.
- Convert `seedTours` to `internalMutation` and run it with `npx convex run`.
- Add a server secret argument to every remaining public function. Check it against a Convex environment variable. Pass it from a small wrapper in `app/lib`.
- Remove `ConvexProvider` and `ConvexReactClient` from `app/root.tsx`.

Do this first, in its own PR.

### 2. Stable tour links (#60)

- [x] Done

`seedTours` deletes each tour by slug and inserts a new one (`convex/tours.ts`, around lines 49-53). Every run creates new IDs. That breaks hard-coded WordPress links and orphans existing Bookings:

- The manage page redirects to `/` because the tour is gone.
- `completeCheckoutAttempt` throws "Tour not found" after PayPal already captured the money. The Booker is charged, gets no Booking, and gets no refund.

Fix:

- Have WordPress link by slug, for example `/tour/film-locations`. Look up tours by slug in the `tour-booking.tsx` loader and action, with a `by_slug` index.
- Change the seed to update existing tours in place instead of deleting them.

Finish this before anyone writes the WordPress links.

### 3. Remove placeholder tour content (#61)

- [x] Done

The tour page shows food-tour placeholder copy and a fake review count:

- `app/routes/tour-booking.tsx`: "Tour · Food" (around line 27), 5 stars "(500)" (around lines 39-40), "Six tastings, recipe card" (around line 68)
- `app/components/stepper/guest-selector.tsx`: "chatting with the chefs"

A made-up review count is an FTC problem, not only a copy problem. Use real tour fields, for example `category` and `highlights`, or remove these blocks.

### 4. Block past time slots (#62)

- [x] Done

`BookingDetailsValidation` only checks that the date is today or later (`app/lib/dates.ts`, `isDateOnOrAfterToday`). At 3 PM a Booker can still pay for today's 9 AM slot.

Fix:

- Server: reject a date and time that has already started in `America/New_York`. Add a lead-time cutoff once the operator picks one (see open questions).
- UI: hide or disable past times in `app/components/stepper/date-selector.tsx`.

### 5. Let the operator block dates (#63)

- [x] Done

Every listed start time is bookable on every date forever. The operator can't close a holiday, a storm day, or a day the guide is sick.

Minimum fix:

- Add a `blockedDates: string[]` field on `tours`, edited from the Convex dashboard.
- Add a maximum booking window, for example 90 days out.
- Enforce both in the booking action and in the date selector.

The schedule answers from the operator may change this.

Shipped: tours have an optional `blockedDates` field, and Bookers can book up to 90 days ahead (`MAX_BOOKING_WINDOW_DAYS` in `app/lib/dates.ts`). Change that constant once #58 settles the window. The booking action rejects both. The date selector sets `max` on the date input and tells the Booker when a picked date is closed.

To block a date, open `/admin/closed-dates`, pick the date and the tours, and select **Close date**. Use **Reopen** in the list to undo it. The next page load picks it up.

Blocking a date only stops new checkouts. It doesn't cancel or refund existing Bookings on that date. Reseeding tours never touches `blockedDates`.

### 6. Tell the business about new Bookings (#64)

- [x] Done

Nobody at the business is notified of a new Booking or cancellation, and there is no roster view. The admin dashboard is item 3 in `docs/tour-booking-roadmap.md`, and it's out of scope for launch.

Scrappy fix:

- Send an email to the operator address on every Booking and every cancellation.
- Use the Convex dashboard `bookings` table as the roster until the admin dashboard exists.

Shipped: each Operator email recipient gets an email for each new Booking, Booker self-cancellation, self-cancellation whose refund PayPal rejects, capacity refund, and refund failure (`sendOperatorNotification` in `app/lib/email.ts`). Booking emails link to the Booking in the operator console, and sign-in returns the Operator to it. The operator console's `/admin/bookings` list is the roster, so the Convex dashboard isn't needed. Its Recent activity panel shows the last 7 days of new Bookings and cancellations, with New markers and a count on the Bookings menu item until the Operator marks them seen in that browser. Operator emails never include the Booker's manage link.

Operators add and remove recipients at `/admin/notifications` (the Convex `operatorRecipients` table, #134). The list holds up to 20 addresses. Each recipient gets a separate email, sent together as one Resend batch request. While the list is empty, the email goes to `OPERATOR_EMAIL`, and the first add keeps that address on the list.

### 7. Stop swallowing email failures (#65)

- [x] Done

Every send function in `app/lib/email.ts` ends in `catch {}`. The confirmation email is the only place the manage/cancel link exists. If Resend rejects a send, the Booker can't cancel and nobody finds out.

Fix:

- Log the error with enough context to find the Booking.
- Alert the operator when the confirmation email fails, so they can contact the Booker. The operator can't resend the link, because only the token hash is stored.

Durable retries are tracked in #54 and #56 and can wait.

### 8. Fix the cancellation cutoff timezone (#66)

- [x] Done

`tourStartAt` in `app/routes/manage-tour.tsx` (around line 46) parses `"2026-09-25 9:00 AM"` in the server's local timezone. Fly runs in UTC, so a 9 AM tour is treated as 5 AM Eastern and the 24-hour cutoff lands 4 to 5 hours early. Confirmed locally: with `TZ=UTC`, `new Date("2026-09-25 9:00 AM")` returns `09:00Z`.

Fix: either set `TZ=America/New_York` under `[env]` in `fly.toml`, or compute the start time in Eastern explicitly. The explicit version doesn't depend on deploy config. Item 4 needs the same helper.

Shipped: the manage page uses `getTourStartAt` from `app/lib/dates.ts`, so the cutoff no longer depends on the server's `TZ`.

### 9. Customer-facing copy and dead links (#67)

- [x] Done

Internal domain terms appear in customer-facing text:

- "Start a new Checkout Attempt" (`app/routes/checkout-cancel.tsx`, around line 66)
- "Your card was not charged by this app" (`checkout-cancel.tsx`)
- "Hi Jose, manage cancellation." and "Payment Status: refund pending" (`manageCancellationCopy` in `app/routes/manage-tour.tsx`)
- "Booking Status: canceled" on the manage page
- "Your Booking Communication record now shows Payment Status: refund failed" (`createRefundFailedEmail` in `app/lib/email.ts`)

Other fixes in the same pass:

- "Browse tours" links to `/v2/book`, which returns a 404 (`manage-tour.tsx`, around line 273). Point it at the WordPress tours page.
- The support address in emails falls back to the literal word "support" (`createRefundFailedEmail` and siblings in `email.ts`). Use `info@cinematicsitesofsavannah.com`, which the footer already uses.
- "Contact support" on the manage page gives no contact details. Add the email address and phone number.

Domain language stays in code and docs. Bookers see plain words.

Shipped: support email, phone, and the WordPress tours URL live in `app/lib/contact.ts`. Update them there if #58 picks different contact details.

## Should do

- [ ] **Check capacity before payment (#69).** Capacity is only checked after capture in `completeCheckoutAttempt` (`convex/checkoutAttempts.ts`). A full slot keeps taking payments and refunding them, and PayPal keeps its fixed fee on refunds. Add a capacity check in the `tour-booking.tsx` action before creating the PayPal order. Showing "full" on time buttons is a nice extra.
- [x] **Add Convex indexes (#68).** Every lookup in `convex/checkoutAttempts.ts` uses `.filter()`, which scans the whole table inside a mutation, so concurrent bookings conflict and retry. Add indexes for `paypalOrderId`, `checkoutAttemptId`, `paypalRefundId`, and tour + date + time. The `slug` index ships with #60.
- [ ] **Return 404 for bad tour IDs (#70).** A malformed ID fails Convex argument validation, and `getTourById` in `app/lib/tours.ts` rethrows it as a 500. The action reads `tour.startTimes` while `tour` can be null (`tour-booking.tsx`, around line 122).
- [x] **Better error page (#71).** `ErrorBoundary` in `app/root.tsx` now links to the tours page and shows the support email and phone. Unknown URLs render it too.
- [x] **Redirect `/` in production (#72).** `/` redirects to the WordPress tours page outside development, so a manage link with a bad token ends up there too.
- [x] **Gate CI (#73).** `.github/workflows/fly-deploy.yml` deploys every push to `main` without running `bun run typecheck` or `bun run test`. It never deploys Convex functions, so the app and backend can drift apart. Add both checks and a `npx convex deploy` step with `CONVEX_DEPLOY_KEY`.
- [ ] **Handle refunds made in the PayPal dashboard (#74).** If the operator refunds from PayPal, for example for a weather cancellation, the Booking stays active. The webhook returns 503 for unknown refund IDs (`PAYMENT.CAPTURE.REFUNDED` in `app/routes/paypal-webhook.ts`), so PayPal retries for days. Return 200 for unknown refunds, and write down the manual process: refund in PayPal, then set `cancelled` in the Convex dashboard.
- [x] **Cap name length (#75).** Booker and guest names are capped at 100 characters and can't contain line breaks.
- [x] **Success page copy (#76).** Paid Bookers are told the manage link is in their email, and a pending payment re-checks every 5 seconds for 2 minutes.
- [ ] **Avoid cold starts (#77).** `fly.toml` has `min_machines_running = 0`, so the first click from WordPress waits on a machine boot. Setting it to 1 costs a few dollars a month.
- [ ] **Error tracking, optional (#78).** Errors only go to Fly logs. A free Sentry project takes about 10 minutes to set up.

## Launch checklist (config, no code)

Tracked in #79.

- [ ] Create a production Convex deployment, separate from dev. Seed the real tours there after item 2 lands.
- [ ] Set the server secret from item 1 in the production Convex environment and in Fly secrets.
- [x] Set up a live PayPal app:
  - live `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` in Fly secrets
  - `PAYPAL_ENV=live` in Fly secrets
  - `VITE_PAYPAL_CLIENT_ID` and `VITE_PAYPAL_ENV=live` as GitHub repo variables (baked in at build time)
- [x] Register a live PayPal webhook at `https://booking.cinematicsitesofsavannah.com/paypal/webhook` for these events:
  - `PAYMENT.CAPTURE.COMPLETED`
  - `PAYMENT.CAPTURE.DENIED`
  - `PAYMENT.CAPTURE.DECLINED`
  - `PAYMENT.CAPTURE.REFUNDED`
  - `PAYMENT.REFUND.FAILED`

  PayPal doesn't offer `CHECKOUT.PAYMENT-APPROVAL.REVERSED` to the live app, so a reversed approval's Checkout Attempt expires at its 30-minute deadline instead.
- [x] Set `PAYPAL_WEBHOOK_ID` in Fly secrets to that webhook's ID. While it is unset, every webhook delivery returns 400.
- [x] Choose the final domain: `booking.cinematicsitesofsavannah.com`. Its Fly certificate is issued. `APP_ORIGIN` goes into PayPal return URLs and into manage links in sent emails, so changing it later breaks old links.
- [x] Add the final domain to `allowedActionOrigins` in `react-router.config.ts` before pointing it at the app. Without it, every form post from that domain returns 400, so Bookers can't check out or cancel and Operators can't sign in. `booking.cinematicsitesofsavannah.com` and the Fly hostname are both listed. Any other domain needs adding the same way.
- [ ] Set `VITE_CONVEX_URL` to the production deployment in GitHub repo variables.
- [ ] Generate a production deploy key in the Convex dashboard (production deployment, then Settings, then Deploy Keys) and add it as the `CONVEX_DEPLOY_KEY` GitHub repository secret. Without it, every deploy from `main` fails at the Convex step (#73).
- [ ] Generate `CONVEX_SERVER_SECRET` and set the same value on the production Convex deployment (`npx convex env set CONVEX_SERVER_SECRET <value> --prod`) and in Fly secrets.
- [ ] Verify the sending domain in Resend (SPF and DKIM). Put `RESEND_FROM_EMAIL` on that domain and `RESEND_API_KEY` in Fly secrets.
- [ ] Send test emails to Gmail and Outlook and confirm they don't land in spam.
- [x] Set `APP_ORIGIN=https://booking.cinematicsitesofsavannah.com` in Fly secrets.
- [x] Set `OPERATOR_EMAIL=cinematicsitesofsavannah@gmail.com` in Fly secrets. It is the fallback recipient while the `/admin/notifications` list is empty. With both empty, operator notifications are only logged.
- [ ] Set `BUSINESS_EMAIL=cinematicsitesofsavannah@gmail.com` in Fly secrets for blind copies of Booker confirmation and cancellation emails. The confirmation copy includes the private manage link, so this inbox must be trusted. Leaving it unset sends no business copy.
- [ ] Run one real live-mode purchase at a low test price, then self-cancel it for a refund. Check webhook deliveries in the PayPal dashboard.
- [ ] Update the WordPress tour links to the production slugs from item 2.
- [ ] Add a privacy policy link to the footer. The app collects names, emails, and payments.

## Can wait

- Rate limiting the booking action. Each submit creates a Convex row and a PayPal order. At low volume, watch the logs instead.
- Durable, retryable Booking Communication (#54, #56).
- Admin dashboard and tour guide view (roadmap items 3 and 4).
- Apple Pay and Google Pay (#50).
- Holding seats during checkout. Two Bookers can still pay for the last spot, and the second one gets an automatic refund.
- Access tokens in request logs. `react-router-serve` logs full URLs, including `?token=`. Low risk for now.

## Open questions for the operator

Tracked in #58. Items 4 and 5 depend on these answers.

- [ ] Do tours run every day at every listed start time, or is the schedule seasonal?
- [ ] How late can someone book? Up to the start time, or a set number of hours before?
- [ ] How far ahead can people book?
- [x] Who should receive new Booking and cancellation emails? `cinematicsitesofsavannah@gmail.com`, set as `OPERATOR_EMAIL`. Operators can now add more recipients at `/admin/notifications` (#134).
- [ ] Is "full refund up to 24 hours before the tour" final?
- [ ] Which support email and phone number should Bookers see?

## Suggested order

1. Item 1, Convex lockdown, in its own PR.
2. Item 2, stable tour links, before anyone writes WordPress links.
3. Items 3 and 9, content and copy.
4. Get answers to the open questions, then items 4, 5, and 8 together. They share the Eastern-time helper.
5. Items 6 and 7, operator notification and email failure alerts.
6. Should-do items, then the launch checklist, ending with the live test purchase.
