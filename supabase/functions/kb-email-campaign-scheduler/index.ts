// Supabase Cron invokes this function hourly with a high-entropy token from Vault.
// The function validates that token against a service-role-only SQL RPC, then asks
// the Render account service to process due email campaigns using its existing mail
// provider configuration. Deploy with JWT verification disabled; the Vault token is
// the function's separate, narrowly scoped trigger gate.
Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const schedulerToken = request.headers.get('x-kb-scheduler-token') || '';
  const accountApi = (Deno.env.get('KINGDOM_BIBLE_ACCOUNT_API') || 'https://kingdom-bible.onrender.com').replace(/\/+$/, '');
  if (!supabaseUrl || !serviceRoleKey || schedulerToken.length < 32) {
    return Response.json({ ok: false, error: 'Scheduler configuration is incomplete' }, { status: 503 });
  }

  try {
    const verify = await fetch(new URL('/rest/v1/rpc/kb_validate_email_scheduler_token', supabaseUrl), {
      method: 'POST',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_token: schedulerToken }),
      signal: AbortSignal.timeout(10000)
    });
    if (!verify.ok) return Response.json({ ok: false, error: 'Scheduler token check failed' }, { status: 503 });
    if (await verify.json() !== true) return Response.json({ ok: false, error: 'Invalid scheduler token' }, { status: 401 });

    const result = await fetch(`${accountApi}/api/internal/email-campaigns/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json'
      },
      body: '{}',
      signal: AbortSignal.timeout(120000)
    });
    const detail = await result.json().catch(() => ({}));
    return Response.json({ ok: result.ok, accountStatus: result.status, result: detail }, { status: result.ok ? 200 : 502 });
  } catch (_) {
    return Response.json({ ok: false, error: 'Account email scheduler is temporarily unavailable' }, { status: 502 });
  }
});
