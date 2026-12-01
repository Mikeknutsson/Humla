import {callbackUrl, encrypt, errorResponse, FortnoxError, fortnoxStore, owner, privateHeaders, readStatus, sameOrigin} from '@/lib/fortnox/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const member = await owner();
  if (!member) return Response.json({error: 'Logga in i Humla med ett ägarkonto för att konfigurera Fortnox.', redirectUri: callbackUrl()},
    {status: 403, headers: privateHeaders});
  try {
    return Response.json(await readStatus(member), {headers: privateHeaders});
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({error: 'Begäran måste komma från Humlas Fortnox-sida.'},
    {status: 403, headers: privateHeaders});
  const member = await owner();
  if (!member) return errorResponse(new FortnoxError('session'));
  const body = await request.json().catch(() => null);
  const id = typeof body?.clientId === 'string' ? body.clientId.trim() : '';
  const secret = typeof body?.clientSecret === 'string' ? body.clientSecret.trim() : '';
  if (!id || !secret || id.length > 512 || secret.length > 2048 || /[\r\n\x00]/.test(id + secret) || id.includes(':')) {
    return Response.json({error: 'Ange giltigt Client ID och Client Secret från samma Fortnox-app.'}, {status: 400, headers: privateHeaders});
  }
  try {
    const result = await fortnoxStore<{conflict?: boolean; saved?: boolean}>(member, 'save', {clientId: encrypt(id), clientSecret: encrypt(secret)});
    if (result.conflict) return Response.json({error: 'Koppla från Fortnox innan du byter klientuppgifter.'}, {status: 409, headers: privateHeaders});
    if (!result.saved) throw new FortnoxError('storage');
    return Response.json({saved: true}, {headers: privateHeaders});
  } catch (error) {
    return errorResponse(error);
  }
}
