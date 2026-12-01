import 'server-only';

import {encryptFortnox, decryptFortnox} from './crypto';
import {setTimeout} from 'node:timers/promises';
import {createClient} from '@/lib/supabase/server';

export const scopes = 'companyinformation invoice supplierinvoice';
export const settingsPath = '/integrationer/ekonomi';
export const callbackPath = '/api/integrationer/fortnox/callback';
export const callbackUrl = () => process.env.FORTNOX_REDIRECT_URI?.trim() || 'https://humla-humla.vercel.app' + callbackPath;
export const privateHeaders = {'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer'};
export const sameOrigin = (request: Request) =>
  request.headers.get('origin') === new URL(callbackUrl()).origin && new URL(request.url).origin === new URL(callbackUrl()).origin;

export class FortnoxError extends Error {
  constructor(public code: 'server' | 'storage' | 'session' | 'credentials' | 'unconnected' | 'busy' |
    'oauth' | 'renew' | 'scope' | 'rate' | 'provider' | 'conflict' | 'revoke') {
    super(code);
  }
}

const errors: Record<FortnoxError['code'], string> = {
  server: 'Fortnox kan inte konfigureras just nu. Humla saknar fungerande serverkonfiguration.',
  storage: 'Fortnox-inställningarna kunde inte läsas eller sparas i Humla Hub. Försök igen.',
  session: 'Din Humla-session behöver förnyas. Logga in igen som ägare.',
  credentials: 'Kontrollera Client ID och Client Secret för samma app i Fortnox Developer Portal.',
  unconnected: 'Anslut Fortnox innan du fortsätter.',
  busy: 'En Fortnox-åtgärd pågår. Försök igen om en stund.',
  oauth: 'Fortnox godkände inte anslutningen. Kontrollera Redirect URI, appens behörigheter och försök ansluta igen.',
  renew: 'Fortnox kunde inte förnya anslutningen. Välj Återanslut till Fortnox.',
  scope: 'Fortnox nekade åtkomst. Kontrollera appens API-behörigheter och företagslicens.',
  rate: 'Fortnox begränsar antalet anrop just nu. Försök igen om en stund.',
  provider: 'Fortnox svarade inte som väntat. Försök igen.',
  conflict: 'Fortnox-inställningarna ändrades under tiden. Uppdatera sidan och försök igen.',
  revoke: 'Fortnox kunde inte bekräfta frånkopplingen. Anslutningen finns kvar i Humla. Försök igen.',
};

export function errorResponse(error: unknown) {
  const code = error instanceof FortnoxError ? error.code : 'storage';
  const status = code === 'session' ? 401 : ['unconnected','busy','conflict'].includes(code) ? 409 :
    ['server','storage'].includes(code) ? 503 : 502;
  return Response.json({error: errors[code]}, {status, headers: privateHeaders});
}

export function setupIssue() {
  const key = process.env.FORTNOX_ENCRYPTION_KEY?.trim() ?? '';
  if (Buffer.from(key, 'base64').length !== 32) return 'Krypteringsnyckeln för Fortnox saknas eller har fel format på Humlas server.';
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      !/^[a-f0-9]{64}$/.test(process.env.FORTNOX_STORE_KEY ?? '')) {
    return 'Humlas server saknar åtkomst till Fortnox-lagringen i Hubben.';
  }
  return null;
}

function encryptionKey() {
  const key = Buffer.from(process.env.FORTNOX_ENCRYPTION_KEY?.trim() ?? '', 'base64');
  if (key.length !== 32) throw new FortnoxError('server');
  return key;
}

export function encrypt(value: string) {
  return encryptFortnox(value, encryptionKey());
}

function decrypt(value: string) {
  try {
    return decryptFortnox(value, encryptionKey());
  } catch {
    throw new FortnoxError('storage');
  }
}

export async function owner() {
  const db = await createClient();
  const {data: {user}} = await db.auth.getUser();
  if (!user) return null;
  const {data: member, error} = await db.from('hub_tenant_members').select('tenant_id')
    .eq('user_id', user.id).eq('role', 'owner').eq('status', 'active').maybeSingle();
  if (error || !member) return null;
  const {data: {session}} = await db.auth.getSession();
  return session?.access_token ? {...member, userId: user.id, authToken: session.access_token} : null;
}

export type FortnoxOwner = NonNullable<Awaited<ReturnType<typeof owner>>>;
type StoreAction = 'status' | 'credentials' | 'token' | 'save' | 'connect' | 'lease' | 'rotate' |
  'release' | 'disconnect' | 'sync' | 'read_saw' | 'save_saw';

export async function fortnoxStore<T>(member: FortnoxOwner, action: StoreAction, data?: object): Promise<T> {
  if (setupIssue()) throw new FortnoxError('server');
  const response = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + '/functions/v1/fortnox-store', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + member.authToken,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      'x-humla-fortnox': process.env.FORTNOX_STORE_KEY!,
    },
    body: JSON.stringify({tenant: member.tenant_id, action, data}),
    cache: 'no-store', signal: AbortSignal.timeout(15000),
  }).catch(() => {throw new FortnoxError('storage');});
  if (response.status === 401) throw new FortnoxError('session');
  if (response.status === 409) throw new FortnoxError('conflict');
  if (!response.ok) throw new FortnoxError('storage');
  return (await response.json()).result as T;
}

function legacyCredentials() {
  const clientId = process.env.FORTNOX_CLIENT_ID;
  const clientSecret = process.env.FORTNOX_CLIENT_SECRET;
  return clientId && clientSecret ? {clientId, clientSecret, version: null} : null;
}

type StoredCredentials = {client_id_ciphertext: string; client_secret_ciphertext: string; updated_at: string};
export async function credentials(member: FortnoxOwner) {
  const row = await fortnoxStore<StoredCredentials | null>(member, 'credentials');
  return row?.client_id_ciphertext ? {
    clientId: decrypt(row.client_id_ciphertext), clientSecret: decrypt(row.client_secret_ciphertext), version: row.updated_at,
  } : legacyCredentials();
}

type StoredStatus = {stored: boolean; connected: boolean; connectedAt: string | null; lastSync: string | null; scopes: string | null};
export async function readStatus(member: FortnoxOwner) {
  const problem = setupIssue();
  if (problem) return {ready: false, configured: false, connected: false, problem, redirectUri: callbackUrl()};
  const status = await fortnoxStore<StoredStatus>(member, 'status');
  return {ready: true, configured: status.stored || !!legacyCredentials(), redirectUri: callbackUrl(), ...status};
}

type Tokens = {access_token: string; refresh_token: string; expires_in: number; scope?: string};
function basic(client: {clientId: string; clientSecret: string}) {
  return 'Basic ' + Buffer.from(client.clientId + ':' + client.clientSecret).toString('base64');
}

export async function exchange(client: NonNullable<Awaited<ReturnType<typeof credentials>>>, body: URLSearchParams) {
  const response = await fetch('https://apps.fortnox.se/oauth-v1/token', {
    method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic(client)},
    body, cache: 'no-store', signal: AbortSignal.timeout(15000),
  }).catch(() => {throw new FortnoxError('provider');});
  if (!response.ok) {
    // Map known OAuth errors without returning or logging the provider payload.
    const rejected = await response.json().catch(() => null);
    if (response.status === 401 || rejected?.error === 'invalid_client') throw new FortnoxError('credentials');
    if (response.status === 429) throw new FortnoxError('rate');
    if (response.status >= 500) throw new FortnoxError('provider');
    throw new FortnoxError(body.get('grant_type') === 'refresh_token' ? 'renew' : 'oauth');
  }
  const tokens: Tokens = await response.json().catch(() => {throw new FortnoxError('provider');});
  if (!tokens?.access_token || !tokens.refresh_token || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0)
    throw new FortnoxError('provider');
  return tokens;
}

export function encryptedTokens(tokens: Tokens) {
  return {access: encrypt(tokens.access_token), refresh: encrypt(tokens.refresh_token),
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000).toISOString(), scopes: tokens.scope};
}

type Connection = {
  access_token_ciphertext: string; refresh_token_ciphertext: string; expires_at: string; connected_at: string;
};
type Lease = {lease: string; connection: Connection; busy?: boolean; missing?: boolean};
async function leased<T>(member: FortnoxOwner, handle: (lease: Lease) => Promise<T>) {
  const locked = await fortnoxStore<Lease>(member,'lease');
  if (locked.missing) throw new FortnoxError('unconnected');
  if (locked.busy) throw new FortnoxError('busy');
  try {
    return await handle(locked);
  } finally {
    await fortnoxStore(member, 'release', {lease: locked.lease}).catch(() => {});
  }
}

export async function token(member: FortnoxOwner, force = false) {
  const stored = await fortnoxStore<Connection | null>(member,'token');
  if (!stored?.access_token_ciphertext) throw new FortnoxError('unconnected');
  const usable = (row: Connection) => Date.parse(row.expires_at) > Date.now() + 120000;
  if (!force && usable(stored)) return decrypt(stored.access_token_ciphertext);
  for (let attempt = 0; ; attempt++) {
    try {
      return await leased(member, async ({lease, connection}) => {
        if (!force && usable(connection)) return decrypt(connection.access_token_ciphertext);
        const client = await credentials(member);
        if (!client) throw new FortnoxError('credentials');
        const fresh = await exchange(client, new URLSearchParams({
          grant_type: 'refresh_token', refresh_token: decrypt(connection.refresh_token_ciphertext),
        }));
        const {saved} = await fortnoxStore<{saved: boolean}>(member, 'rotate', {...encryptedTokens(fresh), lease});
        if (!saved) throw new FortnoxError('conflict');
        return fresh.access_token;
      });
    } catch (error) {
      if (!(error instanceof FortnoxError) || error.code !== 'busy' || force || attempt >= 4) throw error;
      await setTimeout(350 * (attempt + 1));
    }
  }
}

export async function disconnect(member: FortnoxOwner) {
  return leased(member, async ({lease, connection}) => {
    const client = await credentials(member);
    if (!client) throw new FortnoxError('credentials');
    const response = await fetch('https://apps.fortnox.se/oauth-v1/revoke', {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic(client)},
      body: new URLSearchParams({token_type_hint: 'refresh_token', token: decrypt(connection.refresh_token_ciphertext)}),
      cache: 'no-store', signal: AbortSignal.timeout(15000),
    }).catch(() => {throw new FortnoxError('revoke');});
    if (!response.ok || (await response.json().catch(() => null))?.revoked !== true) throw new FortnoxError('revoke');
    const result = await fortnoxStore<{saved: boolean}>(member, 'disconnect', {lease});
    if (!result.saved) throw new FortnoxError('conflict');
  });
}

export async function fortnoxRequest(accessToken: string, path: string, signal = AbortSignal.timeout(15000)) {
  const response = await fetch('https://api.fortnox.se/3/' + path, {
    headers: {Authorization: 'Bearer ' + accessToken, Accept: 'application/json'}, cache: 'no-store', signal,
  }).catch(() => {throw new FortnoxError('provider');});
  if (response.status === 401) throw new FortnoxError('renew');
  if (response.status === 403) throw new FortnoxError('scope');
  if (response.status === 429) throw new FortnoxError('rate');
  if (!response.ok) {
    const information = (await response.json().catch(() => null))?.ErrorInformation;
    const code = String(information?.code ?? information?.Code ?? '');
    const message = information?.message ?? information?.Message;
    // The provider text is only shown inside the authenticated owner's panel.
    // Avoid forwarding anything resembling credentials, a URL, or an identifier.
    const safeMessage = typeof message === 'string' && message.length <= 180 &&
      /^[\p{L}\s.,:;()!?'-]+$/u.test(message) &&
      !/\S{25}|token|password|lösenord|secret|hemlighet|auth|credential|bearer/i.test(message)
      ? message : undefined;
    throw new FortnoxApiError(response.status, /^\d{1,12}$/.test(code) ? code : undefined, safeMessage);
  }
  return response.json().catch(() => {throw new FortnoxError('provider');});
}

export class FortnoxApiError extends FortnoxError {
  constructor(public httpStatus: number, public providerCode?: string, public providerMessage?: string) {
    super('provider');
  }
}

export async function verifyFortnoxCompany(accessToken: string) {
  const company = (await fortnoxRequest(accessToken, 'companyinformation'))?.CompanyInformation;
  if (!company || typeof company !== 'object' || Array.isArray(company)) throw new FortnoxError('provider');
}
