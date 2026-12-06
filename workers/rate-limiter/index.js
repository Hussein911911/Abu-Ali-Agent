// Private Worker reached only via the Pages service binding. No public route.
export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const key = await request.text();
    if (!/^[a-f0-9]{64}$/.test(key)) return new Response(null, { status: 400 });
    const result = await env.LIMITER.limit({ key });
    return Response.json({ success: result.success === true });
  },
};
