import {owner,admin,storageReady,encrypt,credentials,callbackUrl} from "@/lib/fortnox/server";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function GET(){
 const member=await owner();if(!member)return Response.json({error:"Ägarbehörighet krävs."},{status:403,headers});
 if(!storageReady())return Response.json({ready:false,configured:false,connected:false,redirectUri:callbackUrl()},{headers});
 try{
 const db=admin(),tenant=member.tenant_id;
 const [stored,connection,last]=await Promise.all([
 db.from("hub_fortnox_credentials").select("updated_at").eq("tenant_id",tenant).maybeSingle(),
 db.from("hub_fortnox_connections").select("connected_at,updated_at,scopes").eq("tenant_id",tenant).maybeSingle(),
 db.from("hub_fortnox_raw").select("fetched_at").eq("tenant_id",tenant).order("fetched_at",{ascending:false}).limit(1).maybeSingle()]);
 if(stored.error||connection.error||last.error)throw Error("status");
 return Response.json({ready:true,configured:!!await credentials(tenant),stored:!!stored.data,connected:!!connection.data,connectedAt:connection.data?.connected_at,lastSync:last.data?.fetched_at,redirectUri:callbackUrl()},{headers});
 }catch{return Response.json({error:"Fortnox-inställningarna kunde inte läsas."},{status:503,headers});}
}
export async function POST(request:Request){
 if(request.headers.get("origin")!==new URL(request.url).origin)return Response.json({error:"Otillåten begäran."},{status:403,headers});
 const member=await owner();if(!member)return Response.json({error:"Ägarbehörighet krävs."},{status:403,headers});
 if(!storageReady())return Response.json({error:"Krypteringsnyckeln eller serverkonfigurationen saknas."},{status:503,headers});
 const body=await request.json().catch(()=>null);
 const clientId=typeof body?.clientId==="string"?body.clientId.trim():"",clientSecret=typeof body?.clientSecret==="string"?body.clientSecret.trim():"";
 if(!clientId||!clientSecret||clientId.length>512||clientSecret.length>2048||/[\r\n\x00]/.test(clientId+clientSecret))return Response.json({error:"Ange giltigt Client ID och Client Secret."},{status:400,headers});
 try{
 const db=admin(),tenant=member.tenant_id;
 // Do not silently invalidate an active OAuth connection by changing its client credentials.
 const active=await db.from("hub_fortnox_connections").select("tenant_id").eq("tenant_id",tenant).maybeSingle();
 if(active.error)throw Error("connection");
 if(active.data)return Response.json({error:"En aktiv anslutning finns redan. Koppla inte om klientuppgifter utan kontrollerad frånkoppling."},{status:409,headers});
 const {error}=await db.from("hub_fortnox_credentials").upsert({tenant_id:tenant,client_id_ciphertext:encrypt(clientId),client_secret_ciphertext:encrypt(clientSecret),updated_at:new Date().toISOString()});
 if(error)throw error;
 return Response.json({saved:true},{headers});
 }catch{return Response.json({error:"Inställningarna kunde inte sparas."},{status:503,headers});}
}
