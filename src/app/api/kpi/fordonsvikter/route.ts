import {createHash} from 'node:crypto';
import {calculate} from '@/lib/hub/vehicle-weights/calculate';
import {vehicleWeightAccess,readVehicleWeights} from '@/lib/hub/vehicle-weights/data';
import {extractCandidates} from '@/lib/hub/vehicle-weights/import';
import {combinations,optimize,type FleetInput} from '@/lib/hub/vehicle-weights/optimize';
import {validConfig,validDate} from '@/lib/hub/vehicle-weights/validate';
import type {Scenario} from '@/lib/hub/vehicle-weights/model';

export const runtime='nodejs';
const error=(message: string,status: number)=>Response.json({error:message},{status});
const validId=(x: unknown)=>typeof x==='string'&&x.length<=36;
const weight=(x: unknown)=>x===undefined||(typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=30000);

export async function POST(request: Request) {
  const access=await vehicleWeightAccess();
  if (access.status!=='ready') return error('Behörighet för Transportledning krävs.',access.status==='signed-out'?401:403);
  const bytes=Number(request.headers.get('content-length'));
  if (bytes>4_100_000) return error('Filen är för stor. Högsta filstorlek är 4 MB.',413);

  try {
    const workspace=await readVehicleWeights(access);
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      if (!access.canManage) return error('Administratörsbehörighet krävs.',403);
      const file=(await request.formData()).get('pdf');
      if (!(file instanceof File) || file.size>4_000_000) return error('Välj en PDF-fil på högst 4 MB.',400);
      const data=Buffer.from(await file.arrayBuffer());
      if (data.subarray(0,5).toString()!=='%PDF-') return error('Filen är ingen giltig PDF.',400);
      const {PDFParse}=await import('pdf-parse');
      const parser=new PDFParse({data});
      try {
        const info=await parser.getInfo();
        if (info.total>150) return error('Dela upp PDF-filen i dokument med högst 150 sidor.',400);
        const pdf=await parser.getText();
        const candidates=extractCandidates(pdf.pages,workspace.assets);
        return Response.json({reference:`${file.name.slice(0,200)} · SHA-256 ${createHash('sha256').update(data).digest('hex')}`,candidates});
      } catch {
        return error('PDF-filen kunde inte läsas. Kontrollera att den går att öppna och har ett textlager.',422);
      } finally {
        await parser.destroy();
      }
    }

    const body=await request.json();
    if (body?.action==='fetch-fordonskontrollen') {
      if (!access.canManage) return error('Administratörsbehörighet krävs.',403);
      const {data:{session}}=await access.db.auth.getSession();
      if (!session) return error('Logga in igen för att hämta fordonsuppgifter.',401);
      const hub=process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!hub) return error('Humla Hub saknar serverkonfiguration.',503);
      const response=await fetch(new URL('/functions/v1/fordonskontrollen-technical-weights',hub),{
        method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},
        body:JSON.stringify({tenantId:access.tenantId}),cache:'no-store',signal:AbortSignal.timeout(26000),
      });
      const result=await response.json().catch(()=>null);
      if (!response.ok || !Array.isArray(result?.candidates)) {
        return error(typeof result?.error==='string'?result.error:'Fordonskontrolls uppgifter kunde inte hämtas.',502);
      }
      return Response.json({
        source:'fordonskontrollen',reference:'Fordonskontroll · Vägtrafikregistret',...result,
      });
    }
    if (body?.action==='save') {
      if (!access.canManage) return error('Administratörsbehörighet krävs.',403);
      if (body.version!==workspace.version) return error('Underlaget har ändrats. Ladda om sidan innan du sparar.',409);
      if (!validConfig(body.config,workspace)) return error('Kontrollera värden, källor och att fasta kombinationer är unika.',400);
      const {error:insertError}=await access.db.from('hub_vehicle_weight_revisions')
        .insert({tenant_id:access.tenantId,version:workspace.version+1,config:body.config});
      if (insertError?.code==='23505') return error('Underlaget har ändrats. Ladda om sidan innan du sparar.',409);
      if (insertError) return error('Uppgifterna kunde inte sparas.',500);
      return Response.json({version:workspace.version+1});
    }

    const input=body?.input;
    if (!input||!['material','machine'].includes(input.transport)||!validDate(input.date)||typeof input.specialBk4!=='boolean') return error('Ogiltiga beräkningsval.',400);
    if (body.action==='calculate') {
      if (!validId(input.truck)||(input.trailer!==undefined&&!validId(input.trailer))||
          !weight(input.truckCarrierKg)||!weight(input.trailerCarrierKg)) return error('Kontrollera fordon och flakvikt.',400);
      const result=calculate(await readVehicleWeights(access,true),input as Scenario);
      return result ? Response.json(result) : error('Fordonet hittades inte i fordonsflottan.',404);
    }
    if (body.action==='fleet') {
      if (!Array.isArray(input.excluded)||input.excluded.length>300||!input.excluded.every(validId)||
          !Array.isArray(input.locks)||input.locks.length>300||
          !input.locks.every((l: {truck:unknown;trailer:unknown}|null)=>l&&validId(l.truck)&&validId(l.trailer))) {
        return error('Kontrollera urvalet och låsta par.',400);
      }
      const current=await readVehicleWeights(access,true);
      const data=combinations(current,input as FleetInput);
      return Response.json({results:data.results,optimized:optimize(current,input as FleetInput,data)});
    }
    return error('Ogiltig åtgärd.',400);
  } catch (cause) {
    if (cause instanceof SyntaxError) return error('Ogiltigt underlag.',400);
    console.error('[fordonsvikter]',cause instanceof Error ? cause.message : 'Okänt fel');
    return error('Fordonsvikter kunde inte behandla begäran.',500);
  }
}
