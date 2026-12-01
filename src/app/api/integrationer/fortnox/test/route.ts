import {errorResponse, FortnoxError, verifyFortnoxCompany, owner, privateHeaders, sameOrigin, token} from '@/lib/fortnox/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({error: 'Begäran måste komma från Humlas Fortnox-sida.'},
    {status: 403, headers: privateHeaders});
  const member = await owner();
  if (!member) return errorResponse(new FortnoxError('session'));
  try {
    const body = await request.json().catch(() => null);
    const refresh = body?.refresh === true;
    const access = await token(member, refresh);
    await verifyFortnoxCompany(access);
    return Response.json({ok: true, refreshed: refresh}, {headers: privateHeaders});
  } catch (error) {
    return errorResponse(error);
  }
}
