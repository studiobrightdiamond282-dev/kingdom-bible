# Best-effort Render warm-up plan

> **Status: reference only. No cron-job.org job is configured or verified by this release.**
> The proposed 10-minute cadence below is an example, not a confirmed user setting. An earlier
> screenshot showed `*/10 * * * *` (all day); it does not prove that a job was saved or limited
> to the service windows.

## What scheduled pings can and cannot do

Render Free Web Services can spin down after 15 minutes without inbound traffic; waking may take
about a minute. A scheduled health request can reduce cold starts during known service hours,
but it cannot guarantee that a request runs on time or keep the service awake outside those
periods. For dependable no-cold-start availability, use an always-on paid service.

A timer inside the Node process cannot wake a sleeping Free service. The request must come from
an external scheduler or a real visitor.

## Verify the target first

Use this exact URL, with method **GET**:

```text
https://kingdom-bible.onrender.com/health
```

Expected response: HTTP 200 and JSON containing only `status` and an ISO timestamp, for example:

```json
{"status":"ok","timestamp":"2026-11-18T12:00:00.000Z"}
```

The timestamp changes per request. Do not use the Vercel URL as the Render health target: Vercel
is the static reader and may return HTML for `/health`.

A successful health ping only tests and warms the Render service. It does not configure a
scheduler, prove that a scheduled job is saved, or by itself verify every Vercel-to-Render app
route.

## Cron-job.org form labels

When configuring cron-job.org, use its visible labels as follows:

- **Title**: the job name, such as `Wednesday service warm-up`.
- **URL**: the Render health URL above.
- **Crontab expression**: the cron expression in the schedule section lower on the form.
- Set the job timezone to **Africa/Lagos** and the method to **GET**.

The weekly expressions below are a **suggested 10-minute example only**. Create separate jobs for
each line so that a range does not accidentally continue past a service window. Leave the day of
month and month unrestricted (`*`). Cron weekday values here use `0=Sunday`, `3=Wednesday`,
`4=Thursday`, and `5=Friday`.

| Suggested job | Crontab expression | Lagos-time runs |
| --- | --- | --- |
| Wednesday service | `*/10 18 * * 3` | Wednesday 18:00–18:50 |
| Wednesday end check | `0 19 * * 3` | Wednesday 19:00 |
| Before Wednesday | `50 17 * * 3` | Wednesday 17:50, optional pre-warm |
| Thursday service | `*/10 8-9 * * 4` | Thursday 08:00–09:50 |
| Thursday end check | `0 10 * * 4` | Thursday 10:00 |
| Before Thursday | `50 7 * * 4` | Thursday 07:50, optional pre-warm |
| Sunday service | `*/10 8-10 * * 0` | Sunday 08:00–10:50 |
| Sunday late window | `0,10,20,30,40 11 * * 0` | Sunday 11:00–11:40 |
| Sunday end check | `45 11 * * 0` | Sunday 11:45 |
| Before Sunday | `50 7 * * 0` | Sunday 07:50, optional pre-warm |

The end checks are at the stated window boundaries. The pre-warm jobs are earlier than the
requested windows; keep them only if that extra warm-up is wanted. cron-job.org execution can be
delayed, and a cold-start request may time out while Render wakes, so inspect each job's run
history rather than assuming a green status.

## Every third Friday: preserve the monthly rule

Do **not** combine Friday with a restricted day-of-month range such as `15–21` and assume the
result is the third Friday. cron-job.org's schedule predictor applies the standard OR behavior
when both weekday and month-day are restricted. That can run on other Fridays and other dates.

For an exact third-Friday schedule in cron-job.org, create date-specific jobs for each month.
For each month, determine its third Friday (`F`) and the following Saturday (`S`), then replace
`F`, `S`, and `M` with the numeric day-of-month and month values. Leave weekday as `*` in these
expressions so the restricted month-day is the only day selector:

| Job | Crontab expression template | Window covered |
| --- | --- | --- |
| Friday late start | `30,40,50 22 F M *` | Friday 22:30–22:50 |
| Friday night | `0,10,20,30,40,50 23 F M *` | Friday 23:00–23:50 |
| Saturday continuation | `0,10,20,30,40,50 0-2 S M *` | Saturday 00:00–02:50 |
| Saturday end check | `0 3 S M *` | Saturday 03:00 |

This needs four date-specific jobs per month and must be refreshed for the next calendar year, or
handled by a scheduler that natively supports “third Friday.” Do not replace it with every Friday.
An optional pre-warm can be added at 22:20 on that same third Friday (`20 22 F M *`); it is
outside the requested 22:30–03:00 window and is not configured by this release.

## Before enabling

1. Confirm the GET `/health` URL returns the expected JSON from Render.
2. Enter the service windows and timezone shown above, adjusting the example cadence if desired.
3. Use cron-job.org's next-run preview to check every expression, especially the monthly
   Friday/Saturday pairs.
4. Enable only after reviewing the preview; then inspect execution history after each service.

These are best-effort warm-ups, not an uptime SLA. For service-critical availability, use an
always-on Render plan rather than relying on periodic pings.

## References

- [Render Free instance limits](https://render.com/docs/free)
- [Render uptime best practices](https://render.com/docs/uptime-best-practices)
- [cron-job.org FAQ: timeout and execution timing](https://cron-job.org/en/faq/)
- [cron-job.org REST API: schedule fields and weekday values](https://docs.cron-job.org/rest-api.html)
- [cron-job.org open-source execution predictor](https://github.com/pschlan/cron-job.org/blob/master/frontend/src/utils/ExecutionPredictor.js)
