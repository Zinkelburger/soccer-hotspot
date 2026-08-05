// Verifies a Cloudflare Turnstile token. Fails open (with a warning) when
// the TURNSTILE_SECRET binding is missing so a misconfigured deploy doesn't
// silently drop every submission.
async function verifyTurnstile(ctx: any, token: string | undefined): Promise<boolean> {
  const secret = ctx.env.TURNSTILE_SECRET;
  if (!secret) {
    console.warn('TURNSTILE_SECRET is not set — skipping Turnstile verification');
    return true;
  }
  if (!token) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: ctx.request.headers.get('CF-Connecting-IP') ?? '',
      }),
    });
    if (!res.ok) return false;
    const result: any = await res.json();
    return result.success === true;
  } catch {
    return false;
  }
}

export const onRequestPost = async (ctx: any) => {
  const { turnstileToken, ...submission } = await ctx.request.json();
  if (!(await verifyTurnstile(ctx, turnstileToken))) {
    return new Response('Verification failed', { status: 403 });
  }
  const key = 'user-submissions';
  const existing: any[] = (await ctx.env.SPOTS_KV.get(key, { type: 'json' })) || [];
  existing.push({ ...submission, submittedAt: new Date().toISOString() });
  await ctx.env.SPOTS_KV.put(key, JSON.stringify(existing));
  return Response.json({ ok: true });
};
