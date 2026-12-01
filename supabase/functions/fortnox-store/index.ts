import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: {persistSession: false, autoRefreshToken: false},
});
const headers = {'Cache-Control': 'private, no-store'};
const reply = (data: unknown, status = 200) => Response.json(data, {status, headers});
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

Deno.serve(async request => {
  if (request.method !== 'POST') return reply({error: 'method'}, 405);
  const proof = request.headers.get('x-humla-fortnox');
  const bearer = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!proof || !/^[0-9a-f]{64}$/.test(proof) || !bearer) return reply({error: 'access'}, 403);
  const body = await request.json().catch(() => null);
  if (!uuid.test(body?.tenant ?? '') || typeof body?.action !== 'string') return reply({error: 'input'}, 400);
  const {data: {user}, error: authError} = await db.auth.getUser(bearer);
  if (authError || !user) return reply({error: 'access'}, 401);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof)));
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  const {data, error} = await db.rpc('hub_fortnox_server', {
    p_tenant: body.tenant, p_actor: user.id, p_key_sha256: hash, p_action: body.action, p_data: body.data ?? {},
  });
  if (error) {
    if (error.code === '42501') return reply({error: 'access'}, 403);
    if (error.code === '40001') return reply({error: 'conflict'}, 409);
    console.error('Fortnox store operation failed', error.code);
    return reply({error: 'storage'}, 503);
  }
  return reply({result: data});
});
