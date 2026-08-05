export interface VisitRequest {
  spotId: string;
  rating: number;
  visitedAt: string;
  turnstileToken?: string;
}

interface VisitData {
  visits: number;
  ratingSum: number;
}

// Verifies a Cloudflare Turnstile token. Fails open (with a warning) when
// the TURNSTILE_SECRET binding is missing so a misconfigured deploy doesn't
// silently drop every visit report.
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

export const onRequestGet = async (ctx: any) => {
  const url = new URL(ctx.request.url);
  const spotId = url.searchParams.get('spotId');
  if (!spotId) return new Response('Missing spotId', { status: 400 });
  const key = `spot:${spotId}`;
  const data: VisitData | null = await ctx.env.SPOTS_KV.get(key, { type: 'json' });
  const visits = data?.visits ?? 0;
  const rating = data && data.visits ? data.ratingSum / data.visits : null;
  return Response.json({ visits, rating });
};

export const onRequestPost = async (ctx: any) => {
  const body: VisitRequest = await ctx.request.json();
  if (!body.spotId || !body.rating || !body.visitedAt) {
    return new Response('Invalid body', { status: 400 });
  }
  if (!(await verifyTurnstile(ctx, body.turnstileToken))) {
    return new Response('Verification failed', { status: 403 });
  }
  const key = `spot:${body.spotId}`;
  const data: VisitData =
    (await ctx.env.SPOTS_KV.get(key, { type: 'json' })) || { visits: 0, ratingSum: 0 };
  data.visits += 1;
  data.ratingSum += body.rating;
  await ctx.env.SPOTS_KV.put(key, JSON.stringify(data));
  return Response.json({ ok: true });
};
