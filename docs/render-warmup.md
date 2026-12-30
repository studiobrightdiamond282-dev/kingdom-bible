# Render free-service warm-up schedule

## Feasibility

A scheduled external `GET` to the Render Web Service is a workable **best-effort warm-up**. Render says a Free Web Service spins down after 15 minutes without inbound traffic and starts spinning up again when its next HTTP request arrives; startup takes about a minute. The existing `GET /health` handler is a good target: it is public, tiny, read-only, and returns HTTP 200 with only `status` and an ISO timestamp.

This does **not** disable Render's sleep policy outside the scheduled windows, guarantee that every scheduled request arrives on time, or make a Free service production-grade. Render documents 750 Free instance hours per workspace per month and warns that Free instances are not for production. For continuous no-cold-start availability, use a paid always-on Web Service or keep the ministry hub running on the ministry PC.

No code-side timer can solve this: once a Free service is asleep, its process cannot run a timer. The warm-up must come from an external scheduler or real inbound users.

## Verify the target first

Use this exact URL, with no fragment:

```text
https://kingdom-bible.onrender.com/health
```

Configure **GET**, timezone **Africa/Lagos**, and expect HTTP 200 plus JSON like:

```json
{"status":"ok","timestamp":"2026-11-18T12:00:00.000Z"}
```

The timestamp will differ on each request. Do not target the Vercel URL: its static rewrite can return the app shell for `/health`, which is not proof that the Node hub is running and does not wake the Render service.

There is an important deployment distinction in this repository: the PWA is static on Vercel, while `server.js` is documented as the LAN ministry hub. The browser calls `/api/*` on its own origin and the presenter builds phone URLs from LAN discovery. A ping can warm a Render service **if that Render service actually runs this Node server**, but it does not by itself connect the Vercel frontend to a separate Render API. That split would need explicit API-origin, CORS, and public-remote URL work. Confirm the live Render service is serving the JSON health response before relying on the schedule.

## Four service-window jobs

In cron-job.org, create one enabled GET job per service window. Select **all months** and the specified weekday; leave **days of month** set to **all**. Select these hours and minutes:

| Job | Day of week (cron-job.org number) | Hours (Lagos time) | Minutes |
| --- | --- | --- | --- |
| Wednesday service | Wednesday (`3`) | `17, 18, 19` | `0, 10, 20, 30, 40, 50` |
| Thursday morning | Thursday (`4`) | `7, 8, 9` | `0, 10, 20, 30, 40, 50` |
| Sunday service | Sunday (`0`) | `8, 9, 10, 11` | `0, 10, 20, 30, 40, 50` |

The provider's API uses `0=Sunday` through `6=Saturday`; `-1` means “all” for month, day-of-month, or weekday. In the dashboard, choose the equivalent “all/every” option for days of month and months.

### Pre-warm before each window

The first request at the service start can be the cold-start request. Add a separate short warm-up job for each weekly service, using the same weekday, all days of month, all months, the prior hour, and minutes `45, 55`:

| Warm-up job | Day of week | Hour | Minutes |
| --- | --- | --- | --- |
| Before Wednesday | Wednesday (`3`) | `16` | `45, 55` |
| Before Thursday morning | Thursday (`4`) | `6` | `45, 55` |
| Before Sunday | Sunday (`0`) | `7` | `45, 55` |

That gives Render a request about 15 minutes before the window and another about five minutes before it. cron-job.org documents a 30-second request timeout and says execution can be delayed; Render says cold start takes about a minute. As a result, the first pre-warm request might be logged as a timeout while it triggers startup. Check the job history and make sure the later pre-warm and in-window requests return 200. A 5-minute interval during the service window gives more delay margin than 10 minutes, though it still cannot guarantee availability.

## Third-Friday vigil: correction to the supplied schedule

Do **not** combine `Friday` with day-of-month `15–21` in cron-job.org and assume that means only the third Friday. cron-job.org's open-source next-execution predictor treats two restricted day fields with the standard **OR** rule: it matches a selected weekday **or** a selected day-of-month. The supplied combination can therefore run on every Friday and on every date from the 15th through the 21st, not just the third Friday. The same issue affects the proposed Thursday warm-up using Thursday plus days `14–20`.

Two practical choices:

1. **Simplest:** run the vigil window every Friday. Set weekday to Friday (`5`), day-of-month to all, hours `0, 1, 2`, minutes `0, 10, 20, 30, 40, 50`. Add a Thursday warm-up every week at hour `23`, minutes `45, 55` (weekday Thursday `4`, day-of-month all). This is extra warm time on non-vigil Fridays but remains a small, scheduled workload.
2. **Exact third Friday:** create one job per month. For each job, set exactly one month and that month's third-Friday day-of-month; set weekday to all. Use hours `0, 1, 2` and the 10-minute list above. For exact pre-warm, create a separate monthly job for the preceding Thursday's day-of-month, with weekday all, hour `23`, and minutes `45, 55`. Update the date-specific jobs when preparing the next year's calendar. Do not put both a restricted weekday and restricted month-day in the same cron-job.org job.

## Expected cost and reliability

With the three weekly windows plus the pre-warms, the service is active for roughly 48 hours/month. The exact monthly vigil adds about 3–4 hours, for around **51 hours/month** before other usage; warming every Friday instead is roughly **62 hours/month**. These are estimates based on the requested hours and Render's 15-minute idle interval, and assume the service is not kept active by other traffic. They are well below 750 hours if this is the only Free Web Service consuming the workspace pool. A 24/7 ping would use about 720 hours in a 30-day month and almost the entire allowance.

Use cron-job.org's next-run preview before enabling a schedule, then inspect its execution history after each service. The 10-minute cadence leaves only five minutes of slack against Render's 15-minute idle threshold, so scheduler delays can still cause a sleep. Treat this as a way to reduce cold starts during known church hours, not as an uptime SLA.

## Sources

- [Render Free instance limits](https://render.com/docs/free)
- [Render uptime best practices](https://render.com/docs/uptime-best-practices)
- [cron-job.org FAQ: timeout and execution timing](https://cron-job.org/en/faq/)
- [cron-job.org REST API: schedule fields and weekday values](https://docs.cron-job.org/rest-api.html)
- [cron-job.org open-source execution predictor](https://github.com/pschlan/cron-job.org/blob/master/frontend/src/utils/ExecutionPredictor.js)
