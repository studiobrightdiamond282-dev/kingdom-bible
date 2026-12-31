# KINGDOM BIBLE

**Read. Study. Understand. Live the Word.**

A premium, local-first Progressive Web App for Bible reading, Scripture study, prayer journaling, reading plans, memorization, and professional church Scripture presentation.

## New in v1.4.6

- **New Year Scripture positioning and fit.** The verse shifts upward for the 2027 presentation, the artwork receives its own reserved safe area, and long passages are resized/scaled to stay fully inside the capture frame.

## New in v1.4.5

- **New Year presentation artwork clearance.** The 2027 artwork is moved higher and reduced in height, keeping the seasonal writeup clear of projected Scripture; short landscape capture windows use a smaller size. The verse text itself is unchanged.

## New in v1.4.4

- **Stable Render ministry links.** Refreshing Ministry Mode or restarting the in-memory hub can reuse the saved service code instead of forcing a new QR scan. The phone QR/link and the vMix/OBS browser-source URL are shown together with the same code. A hub restart resets the live verse, so resend Scripture after recovery.

## New in v1.4.3

- **Quick-clear phone remote history.** Tap the X beside Recent Scriptures to clear and collapse the history card on this phone. It does not clear the Bible reader's search history or another phone's list; new presentations appear again.

## New in v1.4.2

- **Public Render health contract.** `GET` and `HEAD /health` return HTTP 200 without authentication or side effects; GET contains only `status` and an ISO timestamp. The exact Render URL and best-effort, not-configured warm-up guidance are documented below.
- **Recent verses on the phone remote.** The paired mobile remote shows up to 12 recent distinct passages from the live hub and can resend one; its local cache stores reference metadata, not Scripture text.
- **Projector readability.** Audience Scripture remains bold and oversized, with automatic fit-to-frame behavior for long passages and capture windows.
- **Production baseline preserved.** This release is reconciled with the current 1.4.1 mainline rather than downgrading the Vercel app.

## New in v1.4.1

- **Supabase Auth owns member identity.** Email/password signup, sign-in, email confirmation, Google OAuth (only when configured), and recovery-link password changes use Supabase Auth. Render verifies Supabase access tokens and issues a short-lived HttpOnly account cookie. The administrator remains on the configured Render password flow; member passwords are not copied into the legacy scrypt store.
- **Render remains authoritative for entitlements and billing.** Trials, subscriptions, Paystack, referral wallets, payouts, AI/voice allowances, and admin actions continue to be decided by the Render service. Existing accounts link to a Supabase identity only after a verified email matches; legacy password hashes are cleared when linked. New users receive a Render-managed trial after email verification.
- **Private account-scoped workspace sync.** Profile/preferences, Bible reader position, bookmarks, highlights, notes, prayers, reading progress, quiz/study history, and presentation history save locally first and sync per Supabase user. Row-level security ties browser reads/writes to `auth.uid()`; offline changes queue locally and retry. Clearing a workspace clears the synced account workspace, while other accounts on a shared device remain isolated.
- **Private server-store persistence option.** When `SUPABASE_SERVICE_ROLE_KEY` is configured on Render, the service bootstraps/mirrors its complete premium-store snapshot into the RLS-protected `kingdom_bible_server_state` table and mirrors linked entitlements into `account_entitlements`. This secret is server-only and is never emitted by the static build. Conflicting or unmarked account stores stop the cutover rather than silently selecting or overwriting either source.
- **Auth redirect and release alignment.** Supabase must allow the Vercel reader and Render hub origins (plus localhost for development). Package, app, server, OpenAPI and service-worker release metadata are aligned at 1.4.1.
- **Branded auth and welcome email.** `supabase/templates/` contains branded Confirm signup and Recovery bodies. Supabase's live templates must still be pasted in the Dashboard; the project has no custom SMTP sender, so the sender line is intentionally unchanged. The Render account service sends a one-time branded welcome after verified sign-in when `EMAIL_API_*` is configured.
- **Optional email campaigns.** Member settings save separate, explicit opt-ins for birthday/Christmas/Easter/New Year greetings and product updates. Birthday is month/day only; the user's IANA time zone controls the 9:00 AM local send window. Emails include category-specific one-click unsubscribe links; opening the landing page does not unsubscribe without a POST. Administrators can write and schedule product updates in the gated admin portal. The campaign log, delivery-status and consent-claim migrations are applied, but the five-minute Cron/Edge Function migration is not active; `EMAIL_CAMPAIGNS_ENABLED` defaults off until a verified transactional sender and scheduler deployment are ready. See `supabase/templates/README.md`.

### Supabase deployment checklist

1. Confirm the `kingdom_bible_auth_workspace_v1` migration is recorded for the `kingdom-bible-prod` project, then verify the workspace tables, RLS policies, grants, and Auth trigger. For a fresh project only, apply the idempotent `supabase/schema.sql` before enabling the service key.
2. In Supabase Auth, set the Site URL to `https://kingdom-bible-wine.vercel.app` and allow `https://kingdom-bible-wine.vercel.app/**`, `https://kingdom-bible.onrender.com/**`, and `http://localhost:4173/**` (add `http://127.0.0.1:4173/**` only for local development). Keep email confirmation enabled; configure the project’s email sender before relying on signup/recovery messages.
3. Set Render server variables `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The last value must be a Supabase service-role/secret key and must never be set in Vercel or included in a static build. Set `SUPABASE_GOOGLE_ENABLED=true` only after Google is configured as a Supabase Auth provider and its callback is set to `https://nbfmiribzxaxopqaijkg.supabase.co/auth/v1/callback`.
4. For Vercel static builds, optional `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_GOOGLE_ENABLED` overrides are public configuration only. The build emits `runtime-config.js`; it must never contain `SUPABASE_SERVICE_ROLE_KEY`.
5. Keep the existing Render premium store on its persistent disk during first bootstrap. If a `kingdom_bible_server_state` row already exists alongside an unmarked Render store, stop and reconcile/backup both sources before enabling the service key.
6. Legacy members do not have Render scrypt password hashes copied into Supabase Auth. They should create and confirm a Supabase email/password identity with the same email address; the first verified session links the existing Render account and its trial, subscription, referral wallet, and usage records. Ambiguous duplicate emails or an identity already linked elsewhere require manual support reconciliation.

## New in v1.3.3

- **reCAPTCHA v3 initialization is race-safe.** The client waits for Google's ready callback before checking for `execute`, preventing a fast `script.onload` event from rejecting a valid but still-initializing API.
- **Installed clients refresh.** The app, API version, and service-worker cache advance together so the account fix reaches existing PWA installs.

## New in v1.3.2

- **Quiz review opens after every result.** The score is followed immediately by a visible per-question review with right/wrong status, the submitted answer or a skipped marker, the correct answer, and a button to open the cited Scripture in the reader.
- **Account CAPTCHA support.** reCAPTCHA v3 is verified on the server for registration, password/Google sign-in, and password recovery. The Google secret stays server-only; production activation requires registered keys and allowed hostnames in the Render environment.
- **PWA update.** The package, server, client, OpenAPI document, and service-worker cache version advance together so installed clients can receive these changes.

## New in v1.3.1

- **Natural-language Bible answers.** The Study assistant now preserves the authenticated, monthly-allowance AI flow even though the later-loaded local Study script adds reviewed local responses. AI prompts receive bounded excerpts from the selected public-domain translation, including retrieval for questions such as “Who betrayed Jesus?”
- **Clear local fallback.** When AI is unavailable, the app can answer the Judas question from reviewed Scripture references and labels it as a local study answer rather than generated AI. Other unsupported open-ended questions receive a useful local-mode explanation instead of a generic reference error.
- **PWA update.** The package, server, client, OpenAPI document, and service-worker cache advance together so installed clients can receive this fix.

## New in v1.3.0

- **Daily Bible Quiz:** a deterministic, date-stable 20-question challenge drawn from 60 questions (5 easy, 7 medium, 8 hard). Replays are unlimited; results include scoring, answer review with Bible references, local attempt history, and a preferred-name certificate to download or share. Attempts stay on this device under the active account profile.
- **Seasonal branding:** locally bundled Christmas and 2027 New Year artwork, presentation accents, favicons, touch icons, and date-matched PWA manifests. The seasonal window is Christmas from November 18 through December 30 and New Year from December 31 through January 7; the reader, remote, offline, and status views all remain usable offline.

## New in v1.2.17

- **Auth handoff preserves deep links.** Successful sign-in returns through the shell-owned callback and restores a valid route such as `#ministry` instead of always sending the reader to Home. The book index has a retry path and uses the exact service-worker-cached URL for offline startup.
- **Device data is account-scoped.** Notes, prayers, bookmarks, history, and settings are stored under the active account identifier. Switching accounts saves and reloads separate namespaces; Clear local data removes only the current account’s data. Existing unassigned device data is preserved rather than silently assigned to the first account.
- **Ministry controls reflect live state.** The blank action toggles blank/show, and the service timer persists start, pause, and reset locally and sends validated state to a code-authenticated live hub. Unauthenticated `/api/state` requests no longer expose a presentation or timer; the coded state response is non-cacheable.
- **AI study uses the entitlement endpoint.** When the server reports that its provider is configured, the client calls the authenticated monthly-allowance API, escapes provider output, and shows the remaining allowance. Quota/session errors are explicit; a reader may choose the clearly labelled local study guide when quota is exhausted, and service errors are not presented as AI answers.
- **PWA update and regression coverage.** The package, server, client, and service-worker versions are bumped together. Mocked account, auth, AI, Ministry blank/timer, and coded-state tests cover the new flows without touching real accounts or payments.

## New in v1.2.16

- **One Ministry connection panel.** The static/offline Ministry view combines hub status, local startup guidance, and the live-hub link in one card instead of repeating the same doorway twice.
- **Bible presentation history.** Ministry Mode keeps the 40 most recent distinct Scripture references on this device, with translation and time, and can verify and re-send an entry. History is separate from Search history and can be cleared.
- **Persistent sign-in by default.** Every new registration and successful email/password, Google, or admin sign-in receives a secure, revocable 30-day cookie that survives refreshes and browser restarts. Sign out clears the cookie and revokes the server-side session; passwords are never saved in the browser.

## New in v1.2.15

- **Seven 66-book public-domain / CC0 English editions.** The reader, compare view, search, ministry remote, and Voice Mode include KJV, ASV, WEB, Berean Standard Bible (BSB), Darby (DBY), Young's Literal Translation (YLT), and Geneva (GNV). Geneva keeps its original 1599 spelling and native verse counts, which differ from KJV numbering in some passages. Source-side missing verse entries are audited and visibly marked rather than filled from another edition; see `data/raw/translations/SOURCES.md` and `tests/translations.js`.
- **Translation mismatches fail visibly.** Reader and search assets are checked for HTTP success, book identity, version identity, and chapter structure; missing or malformed translation data cannot silently masquerade as another Bible. The server also rejects unsupported explicit version IDs rather than defaulting them to KJV.
- **Voice aliases stay honest.** Requests for NKJV, NIV, ESV, and AMP are no longer mapped to KJV or WEB. They are not bundled because they are copyrighted; an authorized provider/license is needed before adding them.
- **Regression coverage.** Tests validate all 462 per-book translation files, the search corpora, reader loading, spoken version switching, and API passage resolution.

## New in v1.2.14

- **Sign-in handoff is race-safe.** A delayed page-load or background `/api/auth/me` response can no longer overwrite a newer Google/email sign-in and put the blocking gate back. The Continue button also refuses to treat a missing cached user as an explicit sign-out.
- **Account sessions survive service restarts.** The Node service stores only SHA-256 hashes of session tokens alongside the account store, restores unexpired sessions after restart, and persists logout/revocation. Keep `PREMIUM_STORE_PATH` on Render's mounted persistent disk for this durability.
- **Installed PWA clients receive the fix.** App and service-worker cache versions are bumped; regression tests cover delayed auth responses and session restore/revocation across a server restart.

## New in v1.2.13

- **Sign-in is required before using the reader.** The app now holds signed-out and unverified sessions on an accessible sign-in/sign-up screen; successful sign-out returns to that screen. New accounts receive the existing 30-day free trial. The audience-only `/present` capture route remains public for projector/browser-source use.
- **Account APIs work from the static app origin.** Vercel proxies `/api/*` to the Render account service so auth cookies remain same-origin for web and Capacitor clients, without moving device-local reading data to another domain. The ministry hub check remains separate.
- **Older Android WebViews degrade safely.** App state cloning falls back when `structuredClone` is unavailable, and native splash/status/network plugin startup failures no longer abort the JavaScript bridge.
- **Grant coverage.** Admin duration tests now exercise 1-, 2-, 6-, and 12-month calendar grants; the existing admin portal also retains day/year and permanent grant options.

## Private admin portal

The administrator portal is served by the Node account service at `/admin` after an administrator session is established. It is deliberately separate from the static Vercel reader: the Vercel `/admin` page is only a handoff to the account service, and the portal itself is not bundled in the static build. Vercel proxies `/api/*` requests to the Node service.

The portal provides a summary dashboard; searchable, filterable and paginated account management; complimentary access grants; one-time password recovery codes; account reset/deletion; payment-record and referral-wallet visibility; payout review; notifications; a searchable activity log; and anonymous public-reader analytics. Free grants accept exact whole-number durations in days, calendar months, or calendar years, as well as permanent access. Grants and revocations are audited. Full payout bank details are fetched only when an administrator opens them, and that access is audited. Marking a payout paid is a record-only action after an external transfer—it does not move money. Payment entries and totals describe records stored by the Node service, not a provider settlement/reconciliation report. Do not infer live payment, email, or production configuration from the portal UI.

Admin API security and payout/payment-summary behavior are covered by `tests/premium.js`, `tests/payments.js`, and `tests/analytics.js`.

## New in v1.2.12

- **Profile referrals are role-aware.** Admin and signed-out accounts no longer see a generic app URL or empty wallet presented as referral tracking; standard members keep their unique coded links and wallets.
- **Installed clients receive the fix.** The app and service-worker cache versions are bumped so existing PWA installs refresh.

## New in v1.2.11

- **Upgrade handoffs open once.** The account modal no longer reopens on refresh after an upgrade handoff; referral and Paystack return parameters are preserved.
- **Referral information is accurate for administrators.** The admin account no longer displays a non-trackable, code-less referral link; referral sharing remains available to standard member accounts.
- **Installed clients receive the fix.** The app and service-worker cache versions are bumped.

## New in v1.2.10

- **Administrator checkout respects complimentary access.** Admin accounts now see clear free-access guidance instead of member purchase buttons, with an account-switch option; regular member plans and server-side payment verification remain unchanged.
- **Installed clients receive the UI fix.** The app and service-worker cache versions are bumped so returning PWA users can load the updated subscription screen.

## New in v1.2.9

- **Checkout recovery instead of an endless spinner.** Paystack initialization shows progress, times out after 30 seconds, explains that checkout did not open, and restores the plan buttons for a safe retry. Starting one plan temporarily disables the others to avoid duplicate checkout attempts. No payment is processed until Paystack's hosted checkout opens.
- **PWA clients receive the fix.** Bumped the app, health-check, and service-worker cache versions; automated checkout UI coverage exercises slow, failed, successful, and administrator responses.

## New in v1.2.8

- **Privacy-conscious public-reader analytics.** The Vercel reader sends a fixed app-section slug and a yes/no tab-session start flag to the Node service. Only daily section totals are saved; no account identity, IP, cookies, device IDs, fingerprints, search terms, Scripture references, query strings, referrers, or raw event history is recorded. The admin Analytics tab shows 30-day page-view and approximate tab-visit trends. Do Not Track and Global Privacy Control are respected, and the privacy page provides a local opt-out.
- **Exact complimentary grants.** Administrators can grant whole-number durations in days, calendar months, or calendar years (with validation and sensible upper bounds), or choose permanent access. Grant expiry and duration are audited. Only administrator-granted access can be revoked through the new audited revoke action; paid subscriptions are not canceled by that control.
- **Aggregate retention.** Daily analytics totals are kept for up to 400 days in the same server-side store as account data. For restart durability, set `PREMIUM_STORE_PATH` to a file on the Render service's mounted persistent disk; a container's ordinary filesystem is not a durable backup.

## New in v1.2.7

- **Home product preview.** A silent 34-second, 720p H.264 video shows clearly labeled illustrative sample screens with animated arrows and feature explanations. It is explicitly not a capture of the production app and contains no personal account data. The accessible player does not autoplay; its poster is available offline, while video playback remains network-only. The existing one-minute interactive tour is still available alongside it.
- **More dependable Paystack activation.** Checkout now returns to the app root for automatic reference verification and adds a signature-verified `charge.success` webhook fallback. The server checks transaction reference, account, plan, NGN currency, and the gross amount (including customer-paid fees), and marks repeated webhook delivery idempotently. Checkout is explicitly disabled when public/secret keys are missing, invalid, placeholder values, or from different modes.
- **Self-service password recovery.** Configure a Resend API key and verified sender to email a single-use, 30-minute code. The code is hashed at rest, limited to five guesses, and resend requests are throttled. If email is not configured, the administrator-assisted WhatsApp recovery remains available. Responses do not reveal whether an account exists.
- **Signup and recovery remain on the live account service.** The Vercel reader is static; use its account-service handoff to the Node service for email/password signup, login, Paystack, and recovery.

## New in v1.2.6

- Home includes a one-minute guided tour with animated arrows, target spotlights, captions, seven feature steps, and direct links into the live tools. The preview respects reduced-motion settings, works offline from the PWA shell, and never touches personal reading data.

## New in v1.2.5

- **Reading-plan schedules now cover their promised books.** The annual, New Testament, Gospel, Psalms, and Proverbs plans distribute every scheduled chapter exactly once. Each day lists valid Scripture links that open in the reader; completion advances progress without repeating a day past the plan end.
- **Static legal pages now have real support links.** Vercel builds policy pages from the shared support configuration instead of publishing `{{WHATSAPP_*}}` placeholders.
- **Static admin route now fails honestly.** Vercel `/admin` points to an informational handoff to the live service; the actual admin shell is excluded from the static build and remains behind the Node administrator-session gate.
- **Reminder copy and calendar keys agree with behavior.** Prayer reminders are described as local in-app cards while the app is open, do not request system notification access, and reset on the user's local calendar date.
- **Audit fixes and PWA update.** Corrected damaged UI strings and punctuation, use the signed-in profile name, and bump the app/service-worker release to 1.2.5.

## New in v1.2.4

- **Clean navigation and action icons.** Replaced remaining corrupted C1/replacement glyph sequences in reader controls, cross-reference actions, and the trial-time indicator.
- **Stable phone remote controls.** The current-verse card keeps a fixed height when verses change, and lengthy passages scroll inside it so Next and Previous stay anchored.
- **Cache refresh.** Bumped the service-worker cache and health-check version so installed clients receive the updates.

## New in v1.2.3

- **Clean presentation quotations.** Fixed stray C1 control characters that appeared as square glyphs after Scripture quotes in the presenter preview and audience display; both now use proper curly quotation marks.
- **Cache refresh.** Bump the app and service-worker versions so installed clients receive the corrected rendering.

## New in v1.2.2

- **Phone pairing follows the live hub.** Render is the live ministry hub; the Vercel deployment is the static Bible reader. Start the presentation on Render or on a local Node hub, then use the QR/full phone link from that same hub.
- **No misleading QR codes.** A phone QR is shown only when a real service code and phone-reachable hub URL are available. Localhost links are never sent to a phone; local hubs use a discovered LAN address and explain same-Wi-Fi requirements.
- **Clear phone-side recovery.** The remote distinguishes a real hub's pairing/reference errors from a static-site fallthrough and gives different next steps for hosted and local hubs.
- **Cache refresh.** The service-worker cache and health-check version are bumped so installed clients receive the pairing fix.

## New in v1.2.1

- **Scripture lock for Voice Preacher Mode** scans every interim speech frame. A complete
  book + chapter + verse dispatches immediately when more speech follows; edge references
  use a 350 ms fuse, chapter-only references use a 1.1 second hold, and the dedupe key is
  locked at dispatch so one verse cannot fire twice. `KingdomRef.scan()` exposes `atEnd` for
  this timing decision.
- **In-app User Manual** is available from the Ministry page, Profile, and the `Ctrl/Cmd + K`
  command palette. It covers navigation, reading, search, Ministry setup, Voice Mode and
  microphone/Voicemeeter troubleshooting, secure microphone origins, phone QR pairing, and
  vMix/OBS browser-source setup.
- **KINGDOM BIBLE PRO foundation** adds a 30-day trial with a seven-day warning, Silver
  (₦2,500), Gold (₦5,000), Premium (₦10,000), and Unlimited (₦20,000) monthly plans,
  Paystack server-side checkout boundaries, referral wallets, three-working-day withdrawal
  review, admin free-access grants, secure admin portal entry, profile photo upload, WhatsApp
  support, and privacy/refund pages. Payment and AI secrets are deployment environment values;
  no live credential is committed.
- **Share and earn.** Every account has a referral link (`/?ref=CODE`) shown in Profile and in
  the account sheet, with copy and native-share buttons. Any share from the app — including
  sharing a verse — attaches that link, and `?ref=` is credited on both email registration and
  Google sign-up. Earnings appear under **Earnings & Wallet** in Profile: withdrawable balance,
  people invited, total earned, and a progress bar to the ₦1,000 minimum. Withdraw unlocks at
  ₦1,000 and is reviewed by an administrator.
- **Password handling.** The sign-in form has show/hide. Sign-ins receive a revocable 30-day
  cookie that persists across refreshes and browser restarts; the browser stores only the email
  address — never the password.
  Password recovery can send a one-time 6-digit code through the optional mail API when configured;
  otherwise the admin-assisted recovery flow remains available. Codes are single-use, expire in 30
  minutes, and are stored hashed.
- **Auth email branding and welcome.** Branded Supabase Confirm signup and password-recovery
  templates are in `supabase/templates/`; each keeps its secure confirmation URL. The current
  Supabase project has no custom SMTP sender configured, so the default Supabase sender is
  unchanged. Apply both templates in the Dashboard using `supabase/templates/README.md`. After the
  first verified Supabase sign-in, the account service
  sends a branded welcome once when its optional `EMAIL_API_KEY`, `EMAIL_FROM`, and `EMAIL_API_URL`
  settings are configured; provider acceptance is recorded to avoid repeats. Optional campaign
  settings, consent handling, local delivery, and the remaining activation steps are documented in
  `supabase/templates/README.md`.
- **Profile photos** are downscaled to 320px in the browser, then stored on the account so they
  follow the user to another device. Only PNG/JPEG/WebP data URLs under 512 KB are accepted.
- **Update notifications.** When a new service worker finishes installing, the app shows an
  "Update now" banner; choosing it activates the new version and reloads once. Bump
  `VERSION` in `public/sw.js` (and `VERSION` in `server.js`) on every release or users will
  never be told.
- **Support number.** The WhatsApp number is defined once in `config/site.js`, exposed through
  `/api/premium/config`, and used by the Node-rendered policies and the Vercel build. Static
  policy placeholders are resolved by `scripts/build-static.js`; change the shared config, not
  the generated pages.
- **App icons** are generated from `public/assets/logo.png` by `npm run icons`. The favicon,
  PWA icons, and maskable icon therefore always match the real logo.
- **Shared-link branding.** `public/assets/logo-social.png` (1200×630, built from
  `logo-hero.png` by `npm run social`) is the picture shown when the site URL is shared on
  WhatsApp, Facebook or X. `index.html` wires it up as `og:image` / `twitter:image` with full
  Open Graph, Twitter and canonical tags, hardcoded to the public Vercel build
  (`https://kingdom-bible-wine.vercel.app`). Vercel serves static files with no server, so a
  `{{ORIGIN}}` placeholder there would reach crawlers literally and render as bare text —
  do not switch these back to a placeholder or a relative path. The hub (`server.js`)
  keeps its `{{ORIGIN}}` injection for any other page that still uses it, but leaves
  absolute http(s) urls alone, so both sites emit the same stable share image.
  A relative `og:image` is ignored by every crawler, which is why the link used to preview as
  bare text. The card is deliberately not in the service-worker precache — crawlers never run
  the worker, and 400 KB of image would slow first install for no offline benefit.
- AI study access uses plan fair-use allowances rather than an unsafe promise of unlimited
  paid API usage. The optional provider is configured with `AI_API_KEY`, `AI_API_URL`, and
  `AI_MODEL`. Admin audit records cover security, payment, referral, and withdrawal events;
  public-reader analytics are limited to disclosed daily section totals, with no named visit history,
  location, microphone audio, or private Scripture content.

## New in v1.2

- **Shared Scripture reference engine** (`public/bible-ref.js`) used by the reader, Search,
  Ministry Mode, the phone remote (via `server.js`) and Voice Preacher Mode. It understands
  `John 3:16`, `jn 3 16`, `Jn.3.16`, `1john2:5`, ranges (`John 3:16-18`), whole chapters
  (`Psalm 23`), misspellings (`jhon`, `revelations`) and spoken forms
  (“the book of John chapter number one verse three”). Matching runs in strict-first tiers:
  exact → prefix → subsequence → edit distance. This removes the "Reference not found"
  regression: the old parser accepted only an exact book name with a colon.
- **Voice Preacher Mode (premium, hands-free)** in Ministry Mode: the app listens to the
  sermon and projects every spoken Bible reference to the audience display within
  milliseconds of recognition. Spoken commands: “next verse”, “previous verse”,
  “blank screen”, “show the verse”, “stop listening”. Includes live transcript, per-verse
  latency readout, instant-send or approve-first mode, translation and accent settings.
  - Needs Chrome or Edge (Web Speech API) and a secure page (`https://` or
    `http://localhost:4173`). A plain `http://192.168…` LAN address cannot access the
    microphone — the card explains this honestly instead of failing silently.
  - Recognition accuracy belongs to the browser's speech service; recognised references are
    resolved only against the real canon, never guessed. Free-speech scanning uses the
    strict matching tiers only, so ordinary preaching cannot hallucinate a verse.
- Ministry "Send Scripture live" now accepts ranges and whole chapters, and explains
  exactly why a reference failed instead of a bare "Reference not found".
- `Permissions-Policy` now grants `microphone=(self)` (and nothing else) in both
  `server.js` and `vercel.json`.

## Included in v1.1

- 66-book Bible reader with KJV, ASV, WEB, BSB, DBY, YLT, and GNV public-domain / CC0 translations; source-side missing verses are explicitly marked in the reader
- 1,189 chapters and 31,102 KJV verses
- Full-Bible worker-based text search and reference navigation
- 263,000+ TSK cross-reference links across 29,000+ verses
- Bookmarks, six-color highlights, rich Scripture notes, reading history, and real streak metrics
- Translation comparison and browser device read-aloud
- Private local prayer journal with status and categories
- Daily devotional and nine reading plans
- Scripture memorization practice
- KINGDOM AI local Scripture study assistant with transparent safety boundaries
- Ministry Mode with live presentation screen, SSE/BroadcastChannel synchronization, themes, service timer, vMix and OBS guides
- Phone remote with QR pairing, service-code locking, and server-side Scripture resolution
- Responsive desktop, tablet, mobile, projector and 16:9 display layouts
- Light, dark, sepia, AMOLED, and high-contrast themes
- Installable PWA, runtime caching, offline fallback, accessible keyboard/focus behavior
- Personal JSON data export and local privacy controls
- Security headers, request validation, payload limits, basic rate limiting, health endpoint

## Run locally

```bash
npm start
```

Open `http://localhost:4173`.

## Test

```bash
npm test                  # smoke + reference/voice timing + QR + display auto-fit (no server needed)
node tests/integration.js # full remote/display flow (needs `npm start` running)
npm run test:all          # everything
```

`tests/qr.js` decodes the QR output with an independent decoder and checks the format
info BCH, the finder patterns, the Reed-Solomon syndromes and the exact payload across
all ten QR versions — so the connect code is proven scannable, not just plausible.

`tests/fit.js` extracts `fitText()` **verbatim from `public/app.js`** and runs it against a
mocked layout engine. It proves the audience display never crops a verse, that a single
verse stays projector-large, that the previous 18px floor really did overflow a whole
chapter, and that resizing a vMix input re-fits the text.

## Phone remote + vMix

Use the **same hub** for the presenter, phone remote, and audience display. The main live hub is
Render at `https://kingdom-bible.onrender.com`; the Vercel deployment is the static reader and
does not create service codes or host the pairing API.

### Online hub (recommended)

1. Open the Render hub and choose **Ministry Mode**.
2. Start the service there. The connection card shows the service code, a QR, and a direct
   phone link with the code already included.
3. Scan the QR with the phone camera, tap **Open phone remote**, or copy/open the complete link.
   If scanning fails, use the full link rather than entering a different hub's address.
4. Type a reference (`John 3:16`), pick a translation, and press **Send**.
5. Open the audience display from that same Render hub; it follows phone actions live.

If you begin on Vercel, use **Open Live Ministry Hub**, then start a fresh service in Ministry
Mode on Render. A code created on Vercel or a local hub cannot be used on a different hub.

### Local hub (same Wi-Fi, works without internet)

1. On the ministry computer, run `npm start`. It prints a LAN address such as
   `http://192.168.100.5:4173`.
2. Open Ministry Mode using that address. Scan its QR, tap **Open phone remote**, or copy the
   full phone link. Keep the phone and presenter on the same Wi-Fi; do not use `localhost` on
   the phone, because that points back to the phone itself.
3. If no phone-reachable LAN address is found, the QR stays hidden rather than encoding
   `localhost`. Connect to Wi-Fi, allow Node.js through the firewall, then choose **Check again**.

The phone can send verses, step next/previous (crossing chapter and book boundaries), blank the
display, and switch look. Verses resolve **server-side**, so the phone never downloads the
multi-megabyte Bible files. The phone also shows up to **12 recent distinct Scriptures** from the
paired hub; that history is cached on the phone and can be tapped to present a verse again. It
stores references, translation IDs, and timestamps—not verse text or account data.

**If the phone can't connect**

| Problem | Fix |
| --- | --- |
| Online hub is waking up | Wait briefly, reload the Render hub, then start Ministry Mode there. |
| Local phone times out | Allow Node.js through the computer's firewall on the displayed port; keep both devices on the same non-isolated Wi-Fi. |
| Code is rejected | Use the QR/full link from the same hub that created the session; start a new service if the hub restarted. |
| Verse not found | Check the reference spelling and use an available translation. |

**Pairing security** — every mutating action and the display stream require the 4–6 character
service code; wrong codes are rejected. Codes live in server memory and reset on hub restart.

### vMix / OBS

1. Ministry Mode → **Copy browser-source URL**. It copies the active hub origin plus the live
   service code — a public Render URL for the online hub or a LAN address for a local hub.
   The display and phone remote must use the same hub.
2. vMix → **Add Input → Web Browser**, or OBS → **Browser Source**, at 1920×1080.
3. Paste that URL. The display then follows the phone live.
4. **Open audience display** opens the same coded URL on the ministry PC for a preview.

Because the URL carries the code, restarting the hub or reloading the Ministry page does
not break a running vMix input: the code is reused rather than rotated.

**Text-highlight fix** — vMix/OBS forward synthetic mouse input, which used to drag-select the
verse and paint a highlight across the output. The capture surface now blocks selection, caret,
tap-highlight and drag, and the JS defensively clears any selection the capture browser still
manages to create.

**Never-cropped text** — a long passage (a whole chapter) used to run off the top and bottom of
the frame because the shrink loop gave up at an 18px floor. `fitText()` now binary-searches the
largest font size that fits the frame, and if even the floor overflows it scales the whole block
down uniformly. It re-fits whenever the browser input is resized. `?debug=1` reveals the
connection dot, which is otherwise hidden so it never appears in captured output.

Choose **Transparent (key)** for a keyed overlay; the page body is cleared too, so vMix does not
composite black behind the text.

## Deployment

The app has two production targets, and they deploy separately. GitHub is the source of truth;
a successful GitHub push or merge does **not** by itself prove that both live sites have updated.

**Standing release requirement:** for every production release, publish the release commit to
GitHub, deploy that same revision to **both** production URLs below, and verify each deployment
before calling the release complete. Never assume that deploying one target updates the other.

- **Vercel reader:** <https://kingdom-bible-wine.vercel.app> — static PWA for reading, study,
  search, prayer, plans and devotional work.
- **Render ministry hub:** <https://kingdom-bible.onrender.com> — live `/api/*` service, service
  codes, phone remote and audience presentation stream.

**Static PWA (Vercel)** — Vercel runs `node scripts/build-static.js` and serves the generated
`dist/` directory. The build resolves the legal-page support placeholders from `config/site.js`
and deliberately omits the private admin login shell. `/admin` is a handoff to the live,
session-gated portal; `/privacy` and `/refund` are complete static pages with working WhatsApp
links.

```bash
npm run build:static      # local preview of Vercel's static output
npx vercel --prod         # manual deploy (uses the build and output settings in vercel.json)
```

**Live ministry hub (Render)** — `/api/*`, service codes, phone remote, vMix SSE, and live
presentation run on the Node server at <https://kingdom-bible.onrender.com>. The QR phone link
(`/remote?code=…`) and vMix/OBS browser-source link (`/present?code=…`) are generated from the same
service code. Use both generated links; do not remove or replace their `code` query parameter.
The code is reused after a page refresh and can re-establish the same session after a hub restart;
the presentation itself is in memory, so resend the verse after a restart.

**Local ministry hub** — `npm start` is the optional same-Wi-Fi/offline alternative. It discovers
a LAN address and keeps its session on the ministry computer; phone, presenter, and display
must use that same local hub.

The Vercel static build detects that it has no pairing API and points presenters to Render
instead of showing a fake service code, blank QR, or raw `HTTP 404`. After a GitHub push or merge,
confirm that Vercel and Render both deployed the same revision. If either automatic deploy did not
run, trigger that target's manual production deploy. Verify both live URLs, their relevant
assets/routes, and the Render health/API; a green build or health response alone is not enough.
Record each target's revision and verification result in the release notes.

## Premium deployment configuration

The premium account foundation is server-side and must not be deployed as a static-only site.
Copy `.env.example` into deployment secrets and set a new admin password. Set matching
`PAYSTACK_PUBLIC_KEY` and server-only `PAYSTACK_SECRET_KEY` values from the same Paystack
(test or live) environment. Never commit either key or an admin password. The public config
reports whether checkout is correctly configured; it does not prove the keys are valid with
Paystack or that a live charge has succeeded.

In the Paystack dashboard, register `https://kingdom-bible.onrender.com/api/payments/webhook`
for `charge.success` and `charge.failed`. The server validates `x-paystack-signature` using
`PAYSTACK_SECRET_KEY`, then matches the paid reference, account, plan, NGN currency and amount
to the stored pending transaction. The browser return also calls the authenticated verification
endpoint, so a lost redirect does not depend on that browser to activate a successful payment.
Test this end-to-end in an isolated staging deployment with `PAYSTACK_ALLOW_TEST_MODE=true`, then switch the dashboard and both keys to live and leave that flag off in production. Production will not start checkout with test keys by default.

### reCAPTCHA v3 for account actions

Create a reCAPTCHA v3 key in Google's reCAPTCHA admin console and register the production browser domains `kingdom-bible-wine.vercel.app`, `kingdom-bible-velora-7d47.vercel.app`, `kingdom-bible-git-main-velora-7d47.vercel.app`, and `kingdom-bible.onrender.com`. On the **Render account service**, set `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY`, `RECAPTCHA_MIN_SCORE` (default `0.5`), and `RECAPTCHA_ALLOWED_HOSTNAMES` to the exact hostnames Google reports. The Vercel app fetches the public site key from `/api/premium/config`; do not place the secret in Vercel's static bundle, source control, or chat.

The server calls Google's `siteverify` endpoint and checks success, action, score, and hostname for registration, email login, Google sign-in, password-reset requests, and password changes. The secret is sent only from the server. With both keys absent, existing account access remains available while CAPTCHA is not active; a partial setup or missing hostname allowlist returns `503` on those account actions instead of bypassing verification. reCAPTCHA activates only after the keys and hostname allowlist are all set on Render.

The included `server.js` provides email/password signup and login, a 30-day trial, the seven-day
warning, Paystack initialize/verify/webhook routes, referral wallet entries, withdrawal requests,
admin free-access grants, and an in-app audit log. The JSON store is suitable for local testing
only; production should move it to PostgreSQL or another durable database before taking payments.
Optional self-service password recovery uses Resend: set `EMAIL_API_KEY`, a verified `EMAIL_FROM`,
and `EMAIL_API_URL` (default `https://api.resend.com/emails`). With no sender configured, the
administrator-assisted one-time WhatsApp code flow remains enabled. The AI assistant is optional
and requires `AI_API_KEY`; its “Unlimited” plan is fair-use capped so provider costs cannot grow
without control.

The administrator portal is at `/admin`. Holding the Kingdom Bible logo for 2.5 seconds only
opens that route; actual access still requires `ADMIN_EMAIL` and `ADMIN_PASSWORD`. The admin
can grant free access, review withdrawals, and mark payments complete. Hidden page-by-page
surveillance is intentionally not implemented: audit logs cover authentication, payment,
referral, withdrawal, and security events and are explained in the Privacy Policy.

## Google Play compliance

Two messages appear in Play Console for a sideloaded build. Both are addressed:

- **"App scanning detected installation from an unknown source"** — expected for any APK that
  was not installed from Play. It disappears once the app is distributed through Google Play.
- **"Sensitive permissions detected: Notifications"** — caused by `Notification.requestPermission()`
  in the prayer-reminder dialog. That call has been **removed**; the reminder time is now stored
  locally only, and no OS permission is requested. A smoke-test guard fails the build if the call
  ever returns.

`public/.well-known/assetlinks.json` is included for Trusted Web Activity / Play Store digital
asset linking. The committed file ships an **empty** `sha256_cert_fingerprints` array rather
than a fake value — a placeholder fingerprint silently fails Play verification. Generate the
real one from your upload keystore:

```bash
npm run assetlinks -- ./upload-keystore.jks
```

This runs `keytool`, writes the exact SHA-256 into `assetlinks.json`, and refuses debug
keystores (Play signs releases with the upload key). Commit the result.

## Data and licensing

- **KJV**: Public domain in the United States. Rights vary by jurisdiction (notably the Crown’s prerogative in the UK); production operators must confirm local requirements.
- **ASV (1901)**: Public domain.
- **World English Bible**: Public domain / CC0.
- **Berean Standard Bible (BSB)**: CC0 / public-domain dedication; source and rights-holder notices are recorded in `data/raw/translations/SOURCES.md`.
- **Darby Bible (1889)** and **Young's Literal Translation (1898)**: Public domain.
- **Geneva Bible (1599)**: Public domain.
- Pinned text-source snapshots, upstream file hashes, and edition-specific notices are documented in `data/raw/translations/SOURCES.md`.
- **Cross references**: CrossReferences.org / Treasury of Scripture Knowledge dataset, CC BY 4.0. Attribution must be retained in production.
- The supplied KINGDOM BIBLE logo is used as the product artwork.

NKJV, NIV, ESV, and AMP are copyrighted and are not bundled; adding their text requires a license or authorized provider. “MSB” has not been added because the abbreviation needs confirmation; if you mean Majority Standard Bible, its published scope is New Testament only and it needs a partial-coverage UI rather than being presented as a complete Bible. The read-aloud control uses the browser/operating system speech service and is labeled as device read-aloud.

## Production architecture notes

The reader is local-first for notes, prayers, highlights, and reading progress; those stay in browser storage. The Node account service already implements email/password and optional Google sign-in, a 30-day trial, referral wallets, Paystack checkout when valid keys are configured, timed/permanent admin grants, and live ministry pairing. Vercel proxies `/api/*` to that service; account sessions use HTTP-only cookies. AI, email delivery, and payment operations remain environment-gated, and must not be described as live unless the matching provider configuration is verified.

For a larger production SaaS deployment, remaining work includes:

- A managed database and migrations to replace the current JSON-file account store for multi-instance operation
- A durable persistent disk or database backups, monitoring, and recovery drills
- Object storage with signed URLs if profile-photo/account data outgrows the file store
- A verified transactional-email sender and queue-backed delivery if self-service email recovery is enabled
- Licensed translation/audio providers if the product expands beyond bundled public-domain content
- Production-grade tenant isolation if multi-tenant church accounts are introduced
- External AI provider operation behind server-side citation verification, cost controls, and safety policy

Never place provider secrets in browser code. Use the names in `.env.example` on the server only.

## Health check

The Render backend's public health-check URL is:

```text
https://kingdom-bible.onrender.com/health
```

`GET /health` returns HTTP 200 with exactly a status and ISO-8601 timestamp:

```json
{"status":"ok","timestamp":"2026-11-18T12:00:00.000Z"}
```

`HEAD /health` also returns HTTP 200 and the JSON representation headers, with no body. Both
methods are public and side-effect-free; this route runs before rate limiting and all API or
static-file routes. It does not create a ministry session, attach listeners, read account data,
or expose session state. Vercel intentionally does not proxy `/health`; check the Render URL above.
The best-effort Render warm-up guide is in `docs/render-warmup.md`; no cron job is configured or
claimed by this release.

The service **code is never returned** from `/health`, `/api/network` or `/api/state`. `/api/state` also requires a valid service code and is sent with `Cache-Control: no-store`; unauthorized requests receive `401` without presentation or timer data. Otherwise anyone on the church Wi-Fi could read live ministry state or the pairing code from a public probe.

## Hub detection (why the website cannot run a service)

The phone remote, the service code, the SSE stream and server-side verse resolution live in
`server.js`. Vercel serves the reader assets statically and proxies `/api/*` to Render for
account and application APIs; it deliberately does not proxy `/health`, so it is not mistaken
for the ministry hub. Render remains the live ministry service and phone-pairing host.

`public/hub-probe.js` decides which world the page is in, and the app renders three honest
states instead of pretending:

| State | When | What the presenter sees |
| --- | --- | --- |
| `online` | `/health` returns the minimal valid `{status:"ok", timestamp:<ISO>}` JSON (the previous app marker is accepted during rollout) | Service code and code-bearing phone QR/link for the active hub |
| `static` | Host has no valid JSON `/health` hub response (Vercel; app APIs may still be proxied) | Render live-hub link and local setup instructions |
| `offline` | Nothing answers on a local hub | Online Render and local restart options |

**A status code is never treated as proof.** Vercel answers `GET /health` with **200
`text/html`** (the SPA rewrite catches the route), even though `/api/*` is proxied for account
and app features. A naive `res.ok` check would report a dead ministry hub as live.
`hub-probe.js` validates the minimal status/timestamp response and temporarily accepts the
previous app-marker response during rollout. The phone remote distinguishes JSON hub errors
from a static-page fallthrough.

The card never renders a blank QR canvas, a fake code, or a green **Live** pill without a real
hub. **Check again** re-probes the local hub; on the static reader, the Render doorway is the
correct path to start a live session.

Presenter control still works without a hub: Previous/Next walk the canon locally from the
bundled data, crossing book and chapter boundaries exactly like the server does.

### Pairing stability

`ensureSession()` retires a saved service code **only** on an explicit `401`. A dropped
request or a Wi-Fi blip is not proof the code is stale, and rotating it would orphan every
paired phone plus any vMix input that is mid-service.

## Keyboard shortcuts

Open the keyboard icon in the top bar for the in-app shortcuts guide.

- `→` — Next verse (opens the reader if needed and crosses chapter/book boundaries)
- `←` — Previous verse (opens the reader if needed and crosses chapter/book boundaries)
- `↑` / `↓` — Scroll up/down by about three quarters of a screen; these scroll the open dialog when a dialog is active
- `Ctrl/Cmd + K` — Command search
- `B` — Bible reader
- `S` — Search
- `P` — Ministry presentation

Keyboard shortcuts pause while an input, text area, or select field is focused. Verse navigation and B/S/P do not run while a dialog is open.

## Version

KINGDOM BIBLE v1.4.3 — `package.json`, `server.js`, `public/app.js`, the OpenAPI document and
service-worker cache version are kept in sync, and a smoke test fails the build if they drift.

## Duplicate-folder cleanup (one-time, on the ministry PC)

The canonical source of truth is the Git checkout of
`studiobrightdiamond282-dev/kingdom-bible` (branch `main`).
`C:\Users\DELL\Downloads\kingdom-bible-deploy` is a stale copy — never edit or deploy it.

1. In the canonical repo: `git status --short` must be clean.
2. In the Vercel dashboard: Project → Settings → Git — the project must deploy from
   `kingdom-bible.git` @ `main`, root directory = the repo root (where `vercel.json` lives).
3. Rename the old folder to `kingdom-bible-deploy.ARCHIVED-<date>` (or zip it), never merge
   its files back.
4. Push / redeploy, hard-refresh (`Ctrl+F5`), verify Search + Reader + Ministry, then delete
   the archive after one good service.
