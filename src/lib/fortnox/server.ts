import "server-only";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createCipheriv,createDecipheriv,randomBytes } from "node:crypto";

export const scopes="companyinformation bookkeeping costcenter invoice supplierinvoice payment customer supplier project";
export const callbackUrl=()=>process.env.FORTNOX_REDIRECT_URI || "https://humla-humla.vercel.app/api/integrationer/fortnox/callback";
export function storageReady(){return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY&&process.env.NEXT_PUBLIC_SUPABASE_URL&&Buffer.from(process.env.FORTNOX_ENCRYPTION_KEY||"","base64").length===32);}
export async function credentials(tenantId:string){if(!storageReady())return null;const {data,error}=await admin().from("hub_fortnox_credentials").select("client_id_ciphertext,client_secret_ciphertext").eq("tenant_id",tenantId).maybeSingle();if(error)throw Error("Fortnox credential storage unavailable");if(data)return {clientId:decrypt(data.client_id_ciphertext),clientSecret:decrypt(data.client_secret_ciphertext)};const clientId=process.env.FORTNOX_CLIENT_ID,clientSecret=process.env.FORTNOX_CLIENT_SECRET;return clientId&&clientSecret?{clientId,clientSecret}:null;}
export async function configuration(tenantId:string){return Boolean(await credentials(tenantId));}
export function admin(){const key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!key)throw Error("Missing service key");return createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,key,{auth:{persistSession:false,autoRefreshToken:false}});}
function encryptionKey(){const key=Buffer.from(process.env.FORTNOX_ENCRYPTION_KEY||"","base64");if(key.length!==32)throw Error("FORTNOX_ENCRYPTION_KEY must be 32 bytes base64");return key;}
export function encrypt(s:string){const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",encryptionKey(),iv);const payload=Buffer.concat([cipher.update(s,"utf8"),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),payload]).toString("base64");}
export function decrypt(s:string){const buf=Buffer.from(s,"base64"),dec=createDecipheriv("aes-256-gcm",encryptionKey(),buf.subarray(0,12));dec.setAuthTag(buf.subarray(12,28));return Buffer.concat([dec.update(buf.subarray(28)),dec.final()]).toString("utf8");}
export async function owner(){const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)return null;const {data}=await db.from("hub_tenant_members").select("tenant_id").eq("user_id",user.id).eq("role","owner").eq("status","active").maybeSingle();return data;}
export async function basic(tenantId:string){const c=await credentials(tenantId);if(!c)throw Error("Fortnox not configured");return "Basic "+Buffer.from(c.clientId+":"+c.clientSecret).toString("base64");}
export async function exchange(tenantId:string,body:URLSearchParams){const response=await fetch("https://apps.fortnox.se/oauth-v1/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Authorization:await basic(tenantId)},body,cache:"no-store"});if(!response.ok)throw Error("Fortnox token exchange failed: "+response.status);return await response.json() as {access_token:string;refresh_token:string;expires_in:number;scope?:string};}
export async function token(tenantId:string){const db=admin();const {data,error}=await db.from("hub_fortnox_connections").select("*").eq("tenant_id",tenantId).single();if(error||!data)throw Error("Fortnox not connected");if(new Date(data.expires_at).getTime()>Date.now()+120000)return decrypt(data.access_token_ciphertext);const fresh=await exchange(tenantId,new URLSearchParams({grant_type:"refresh_token",refresh_token:decrypt(data.refresh_token_ciphertext)}));const {error:saveError}=await db.from("hub_fortnox_connections").update({access_token_ciphertext:encrypt(fresh.access_token),refresh_token_ciphertext:encrypt(fresh.refresh_token),expires_at:new Date(Date.now()+fresh.expires_in*1000).toISOString(),updated_at:new Date().toISOString()}).eq("tenant_id",tenantId);if(saveError)throw Error("Unable to persist rotated Fortnox refresh token");return fresh.access_token;}
export async function fortnoxGet(tenantId:string,path:string) {
  return fortnoxRequest(await token(tenantId),path);
}
export async function fortnoxRequest(accessToken:string,path:string,signal?:AbortSignal) {
  const response=await fetch("https://api.fortnox.se/3/"+path,{
    headers:{Authorization:"Bearer "+accessToken,Accept:"application/json"},cache:"no-store",signal,
  });
  if(!response.ok)throw Error("Fortnox API "+response.status);
  return response.json();
}
