// Edge Function: report-location
//
// The app POSTs its latest { lat, lng, accuracy } here. We:
//   1. store the location and compute proximity matches (report_location RPC,
//      run as the calling user so auth.uid() is correct), then
//   2. with the service role, look up each observer's push tokens and the
//      target's name, and send Expo push notifications.
//
// Raw locations and push tokens never reach any client — only the resulting
// "X is nearby" push does.

import { createClient } from 'jsr:@supabase/supabase-js@2';

type Match = { obs_id: string; tgt_id: string; dist_m: number };

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'missing authorization' }, 401);

  let body: { lat?: number; lng?: number; accuracy?: number };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  const { lat, lng, accuracy } = body;
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return json({ error: 'lat and lng (numbers) are required' }, 400);
  }

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // 1) Store location + compute matches as the calling user.
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: matches, error } = await userClient.rpc('report_location', {
    p_lat: lat,
    p_lng: lng,
    p_accuracy: accuracy ?? null,
  });
  if (error) return json({ error: error.message }, 400);

  const notify = (matches ?? []) as Match[];
  if (notify.length === 0) return json({ ok: true, notified: 0 });

  // 2) Resolve push tokens (per observer) and target names with the service role.
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const observerIds = [...new Set(notify.map((m) => m.obs_id))];
  const targetIds = [...new Set(notify.map((m) => m.tgt_id))];

  const [{ data: tokens }, { data: profiles }] = await Promise.all([
    admin.from('push_tokens').select('user_id, expo_token').in('user_id', observerIds),
    admin.from('profiles').select('id, username, display_name').in('id', targetIds),
  ]);

  const nameById = new Map<string, string>(
    (profiles ?? []).map((p) => [p.id, p.display_name || p.username]),
  );
  const tokensByUser = new Map<string, string[]>();
  for (const t of tokens ?? []) {
    const list = tokensByUser.get(t.user_id) ?? [];
    list.push(t.expo_token);
    tokensByUser.set(t.user_id, list);
  }

  const messages = notify.flatMap((m) => {
    const who = nameById.get(m.tgt_id) ?? 'Ein Freund';
    return (tokensByUser.get(m.obs_id) ?? []).map((to) => ({
      to,
      sound: 'default',
      title: 'Jemand ist in der Nähe 👋',
      body: `${who} ist gerade in deiner Nähe.`,
      data: { type: 'proximity', targetId: m.tgt_id, distance: Math.round(m.dist_m) },
    }));
  });

  if (messages.length > 0) {
    await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
    });
  }

  return json({ ok: true, matches: notify.length, notified: messages.length });
});
