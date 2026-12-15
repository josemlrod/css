# Launch test checklist

Run this on production (`https://booking.cinematicsitesofsavannah.com`) right after it's turned on, before Bookers arrive from WordPress. Each line says what to do and what you should see. Tick it off when you see it.

Use the $1 `test-tour` for anything that takes money. It goes through the real PayPal, email, and refund flow, and only signed-in Operators can see it. Refund every test Booking before you finish (see "Clean up").

## Before you start

- [ ] Sign in to `/admin` on one browser. Keep a second, private window signed out. The signed-out window is the Booker.
- [ ] In the signed-in browser, open `/tour/test-tour`. If it says "not found", create it once with `bun run seed:test-tour --prod`.
- [ ] Remember that `test-tour` only loads where an Operator is signed in. Sign in to `/admin` on any other browser or phone you use to book it.
- [ ] Have two inboxes you can read: one Gmail and one Outlook or iCloud.
- [ ] Open the PayPal live dashboard on the Webhooks page, so you can watch deliveries.
- [ ] Open `fly logs` in a terminal and leave it running.
- [ ] Have a phone ready (one iPhone with Safari, one Android with Chrome if you can).

## 1. Getting to a tour

- [ ] Click every tour link on the WordPress site. Each one opens the right tour on the booking site, with the real name, price, photo, and meeting point.
- [ ] Note how long the first click takes after the site has been idle. If it's slow, that is the cold start in #77.
- [ ] Open `/`. It sends you to the WordPress tours page.
- [ ] Open a made-up URL such as `/tour/not-a-tour`. You see a friendly error page with the tours link, support email, and phone.
- [ ] Open `/tour/test-tour` in the signed-out window. It shows "not found". In the Operator window it loads.

## 2. Booking form (signed-out window)

- [ ] Pick today. Start times that have already passed in Eastern time are disabled.
- [ ] Try a date more than 90 days out. You can't pick it.
- [ ] In `/admin/closed-dates`, close tomorrow for one tour. Pick that date on the tour page. You're told the date is closed. Reopen it afterward.
- [ ] The guest picker stops at the tour's capacity.
- [ ] With 3 guests, two optional guest-name boxes appear. Lower to 2 guests and only one remains.
- [ ] Leave name or email blank, or type a bad email. You get a clear message and can't continue.
- [ ] The review step shows the right tour, date, time, guests, guest names, and total.

## 3. Paying

Book `test-tour` from the Operator window for these. Use a date more than 24 hours away, unless the step says otherwise.

- [ ] **Pay with a PayPal account.** You land on a success page that says the Booking is confirmed and the manage link is in your email.
- [ ] **Pay with a card as a guest** (no PayPal login). Same result.
- [ ] **Close the PayPal window without paying.** You land on a cancel page in plain words, nothing is charged, and you can start again.
- [ ] Refresh the success page. It still says confirmed, and no second email arrives.
- [ ] Sign in to `/admin` on a phone and repeat one payment there. The PayPal window and the card form both work and fit the screen.
- [ ] In the PayPal dashboard, each payment shows a `PAYMENT.CAPTURE.COMPLETED` webhook delivery with a 200 response. If you see a 400, check `fly logs`. `paypal.webhook_rejected` means `PAYPAL_WEBHOOK_ID` is wrong (#131). `paypal.webhook_failed` means PayPal's event was genuine but the app failed to process it.

## 4. Emails after a Booking

For each Booking above, check every inbox.

- [ ] **Booker confirmation** arrives in the inbox, not spam, in both Gmail and Outlook.
- [ ] It shows the right tour, date, time, guest count, guest names, meeting point, and the amount actually paid.
- [ ] Its manage link starts with `https://booking.cinematicsitesofsavannah.com`, not the Fly hostname, and opens the Booking.
- [ ] It includes the Rescheduling Policy and the business email and phone.
- [ ] Reply to it. The reply goes to `cinematicsitesofsavannah@gmail.com`.
- [ ] The business inbox gets a blind copy (only if `BUSINESS_EMAIL` is set).
- [ ] **Operator "New Booking" email** reaches every recipient on `/admin/notifications`. It links to `/admin/bookings/...` and does not contain the Booker's manage link.

## 5. Managing and canceling (Booker)

- [ ] Open the manage link. It shows the Booking details and that you can cancel until 24 hours before the tour.
- [ ] Change one character of the `token` in the manage link. You land on the WordPress tours page, not the Booking.
- [ ] **Cancel a Booking more than 24 hours out.** The page says it's canceled and the refund is on its way.
- [ ] The Booker gets a cancellation email with the Cancellation Policy. The business inbox gets a copy. Operators get a "Booking canceled" email.
- [ ] PayPal shows the refund, and a `PAYMENT.CAPTURE.REFUNDED` webhook delivery returns 200.
- [ ] In `/admin/bookings`, that Booking shows canceled, and its payment status moves from refund pending to refunded within a few minutes.
- [ ] **Book a slot less than 24 hours away** (for example tomorrow at 9:00 AM, booked after 9:00 AM today). Its manage page says it can't be canceled online and shows the support contact.

## 6. Operator console

- [ ] Sign out, then sign in at `/admin/login` with an allowlisted email. It works.
- [ ] Try to sign in with an email that isn't on the allowlist. You're refused.
- [ ] Signed out, click the link in a "New Booking" email. You're asked to sign in, then land on that Booking.
- [ ] `/admin/bookings` lists the test Bookings. Recent activity shows them as New, and "Mark all as seen" clears the count.
- [ ] Booking detail shows guest names, or "None".
- [ ] **Cancel the under-24-hours Booking from the console.** It cancels and refunds even inside the cutoff. The Booker gets the cancellation email. Operators get no email for this.
- [ ] `/admin/tours`: change a test-tour setting (for example a start time), save, and see it on the tour page after a reload. Change it back.
- [ ] `/admin/notifications`: add a second address you can read. Make a $1 Booking and confirm both addresses get their own email. Remove the address.

## 7. Edge cases worth one try each

- [ ] **Last spot taken during checkout.** Set `test-tour` capacity to 2 in `/admin/tours`. Use two browsers that are both signed in to `/admin`. In each, pick the same date and time with 2 guests and pay. Pick a slot with no active test Bookings in `/admin/bookings`, or the first payment gets refunded too. The first gets a Booking. The second gets an automatic refund, and both that Booker and Operators get a refund email. Set capacity back to 10.
- [ ] **Abandoned checkout.** Start a payment, close the browser, and wait 30 minutes. In the Convex dashboard, that Checkout Attempt shows `expired`, and no Booking exists.
- [ ] **One real tour, not the test tour.** Go through a real tour up to the PayPal window to confirm its price and times are right. Only pay if you're happy to lose PayPal's fee on the refund.

## 8. Health checks while testing

- [ ] `fly logs` shows no errors during the runs above. Most are JSON lines with `"level":"error"`. Operator sign-in problems and crashes print plain error text instead. Common events are `email.failed`, `checkout.capture_failed`, `checkout.completion_failed`, `refund.failed`, `refund.record_failed`, and `paypal.webhook_failed`.
- [ ] The browser console on the tour page shows no blocked-script (CSP) errors.
- [ ] Every PayPal webhook delivery in the dashboard ends with a 200. A refund event can get a 503 first while the app saves the refund. PayPal retries it.

## Clean up

- [ ] Every test Booking is canceled and shows refunded in `/admin/bookings`.
- [ ] `test-tour` capacity is back to 10 and its settings match what they were.
- [ ] Any dates closed for testing are reopened.
- [ ] Test addresses are removed from `/admin/notifications`.

## Known gaps to tell the operator before launch

These are open issues. None block launch, but the operator should know them.

- Refund from the booking site or `/admin`, not from the PayPal dashboard. A PayPal-dashboard refund leaves the Booking active (#74).
- A full time slot still takes payment and refunds it automatically. PayPal keeps its fee (#69).
- The first visit after idle time can take a few seconds while the server starts (#77).
- Open questions about schedule, booking cutoff, and policy are still in #58.
