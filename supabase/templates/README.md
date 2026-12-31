# KINGDOM BIBLE email templates and campaigns

## Confirm signup and password recovery

Supabase Auth currently sends messages through its default sender. The project has no SMTP host, sender address, or SMTP credentials configured, and I could not verify a no-cost custom sender from the existing setup. Per the requested fallback, use body-only branding; no SMTP provider, domain, or paid service was added.

`confirm-signup.html` brands signup confirmation and keeps Supabase's required `{{ .ConfirmationURL }}` link. `recovery.html` does the same for Supabase password-reset messages. To apply them in the Supabase Dashboard:

1. Open **Authentication → Email Templates → Confirm signup**.
2. Set the subject to **Confirm your KINGDOM BIBLE email address**, paste `confirm-signup.html` into the message body, and save.
3. Open **Authentication → Email Templates → Reset Password** (shown as **Recovery** in some Supabase views).
4. Set the subject to **Reset your KINGDOM BIBLE password**, paste `recovery.html` into the message body, and save.
5. Test a signup and a password-reset request to an inbox you control; confirm both links return to the intended KINGDOM BIBLE screens.

The Supabase project-management connection available to this workspace can read general Auth settings but does not expose template editing. The live templates therefore remain unchanged until the dashboard steps above are completed.

The logo is hosted publicly at `https://kingdom-bible-wine.vercel.app/assets/logo.png`. Email clients may hide remote images until recipients choose to display them, so each template also includes KINGDOM BIBLE as text.

## Welcome after first sign-in

The Node account service sends a one-time branded welcome after the first verified Supabase sign-in, and records the provider-accepted timestamp on that account to prevent repeats. If the API call fails, it retries on a later verified sign-in; an idempotency key is also sent to the mail API. Sending is enabled only when `EMAIL_API_KEY`, `EMAIL_FROM`, and HTTPS `EMAIL_API_URL` are configured on the account service. I did not add or change those settings or secrets. If the account service does not already have an approved no-cost transactional sender configured, welcome delivery remains dormant until one is set up.

## Birthday, celebration, and product-update campaigns

- Profile settings store separate, unchecked-by-default opt-ins for celebration greetings and product/feature updates. The birthday date is month/day only; a birth year is never collected. The account's IANA time zone determines the 9:00 AM local send time for both categories.
- The selected celebration dates are December 25 (Christmas), Gregorian Easter Sunday, January 1 (New Year), and the user's birthday. February 29 birthdays are observed on February 28 in non-leap years.
- Every campaign carries category-specific RFC one-click unsubscribe headers and a visible body link. The unsubscribe token turns off only the category that generated it; users can manage both choices in their account settings.
- Administrators can write and queue product announcements in the gated admin portal (or use `POST /api/admin/email-updates` with `{ "subject": "...", "message": "...", "scheduledAt": "optional ISO timestamp" }`). The optional timestamp is the earliest release instant; each opted-in reader receives it on the first local 9:00 AM after that instant.

The `email_campaigns_v1` state/RPC migration, `email_campaign_status_v1` recipient-status migration, and `email_campaign_consent_claim_v1` send-time consent recheck migration are applied to the active Supabase project. The runner source is `supabase/functions/kb-email-campaign-scheduler/index.ts`; it asks the Render account service to send mail using its `EMAIL_API_*` configuration. The companion `supabase/migrations/20261119_email_campaign_scheduler.sql` is deliberately **not applied**: it enables `pg_cron` and `pg_net`, stores a private trigger token in Vault, and schedules a five-minute job to hit the local 9:00 AM window. Apply it only after the account-service code and Edge Function are deployed and the project's plan/usage implications are confirmed. Keep `EMAIL_CAMPAIGNS_ENABLED=false` until a verified sender and that scheduler are ready; this prevents opted-in preferences from being mistaken for active delivery.
