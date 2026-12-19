import {KpiDetailShell} from "@/app/_components/kpi-detail-shell";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { ForemanPasswordForm, type PasswordResult } from "./foreman-password-form";
import {MemberAccessEditor, type MemberAccess} from "./member-access-editor";
import {basePermissions,dashboardFeatures,featureCode} from "@/lib/hub/dashboard-features";

export const dynamic = "force-dynamic";

async function ownerContext() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/kpi/login");
  const { data: membership } = await db.from("hub_tenant_members").select("tenant_id,role").eq("user_id", user.id).eq("status","active").eq("role","owner").limit(1).maybeSingle();
  if (!membership) return null;
  return { db, tenantId: membership.tenant_id };
}

type OwnerContext = NonNullable<Awaited<ReturnType<typeof ownerContext>>>;
type Member = {user_id:string; display_name:string|null; role:string; status:string; email:string|null; emailConfirmed:boolean};
const errors:Record<string,string> = {
  access:"Du saknar behörighet att hantera det här kontot.",
  duplicate:"E-postadressen används redan av ett konto.",
  validation:"Kontrollera uppgifterna. Lösenordet behöver vara minst 12 tecken och högst 72 byte.",
  create:"Kontot kunde inte skapas.",
  membership:"Kontot kunde inte knytas till arbetsytan.",
  update:"Kontostatusen kunde inte ändras.",
  reset:"Lösenordet kunde inte ändras.",
  confirm_email:"E-postadressen kunde inte bekräftas.",
  email_changed:"E-postadressen har ändrats. Uppdatera sidan och kontrollera adressen igen.",
  shared_account:"Kontot används i flera arbetsytor. Användaren behöver själv använda en inloggningslänk.",
  permissions:"Behörigheterna kunde inte sparas. Kontrollera uppgifterna och försök igen.",
  unavailable:"Kontohanteringen kunde inte nås. Försök igen.",
};

async function accountRequest(owner:OwnerContext, payload:Record<string,unknown>) {
  const { data, error } = await owner.db.functions.invoke("kpi-foreman-accounts", {
    body:{ ...payload, tenantId:owner.tenantId },
  });
  if (!error) return {data,error:null};
  if (error instanceof FunctionsHttpError) {
    const body=await error.context.json().catch(()=>null);
    if (typeof body?.error==="string" && Object.hasOwn(errors,body.error)) return {data:null,error:body.error};
  }
  return {data:null,error:"unavailable"};
}

async function changeAccount(action:string, success:string, fields:Record<string,unknown>) {
  const owner=await ownerContext();
  if(!owner) redirect("/kpi");
  const result=await accountRequest(owner,{action,...fields});
  redirect("/kpi/anvandare?"+new URLSearchParams(result.error?{error:result.error}:{success}));
}

async function createAccount(formData:FormData) {
  "use server";
  await changeAccount("create","created",{
    role:formData.get("role"),name:formData.get("name"),email:formData.get("email"),password:formData.get("password"),
  });
}
async function changeStatus(formData:FormData) {
  "use server";
  await changeAccount("status","updated",{id:formData.get("id"),status:formData.get("status")});
}
async function confirmEmail(formData:FormData) {
  "use server";
  await changeAccount("confirm_email","email_confirmed",{id:formData.get("id"),email:formData.get("email")});
}
async function resetPassword(_previous:PasswordResult, formData:FormData):Promise<PasswordResult> {
  "use server";
  const owner=await ownerContext();
  if(!owner)return {success:false,message:errors.access};
  const result=await accountRequest(owner,{
    action:"reset",id:formData.get("id"),password:formData.get("password"),
  });
  if(result.error)return {success:false,message:errors[result.error]??errors.unavailable};
  return {success:true,message:"Lösenordet har ändrats. Användaren kan logga in med det nya lösenordet."};
}

async function saveMemberAccess(formData:FormData) {
  "use server";
  const owner=await ownerContext();
  if(!owner)redirect("/kpi");
  const userId=formData.get("id"), raw=formData.get("changes");
  if(typeof userId!=="string"||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(userId)||typeof raw!=="string"||raw.length>10000)redirect("/kpi/anvandare?error=permissions");
  let changes:Record<string,boolean>;
  try {
    const value=JSON.parse(raw);
    const allowed=new Set<string>([...basePermissions.map(p=>p.code),...dashboardFeatures.map(f=>featureCode(f.id))]);
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.entries(value).some(([k,v])=>!allowed.has(k)||typeof v!=="boolean"))throw new Error("invalid");
    changes=value;
  }catch{redirect("/kpi/anvandare?error=permissions");}
  const {error}=await owner.db.rpc("hub_set_dashboard_member_access",{p_tenant_id:owner.tenantId,p_user_id:userId,p_changes:changes});
  redirect("/kpi/anvandare?"+new URLSearchParams(error?{error:"permissions",member:userId}:{success:"permissions",member:userId}));
}

export default async function UsersPage({searchParams}:{searchParams:Promise<{error?:string;success?:string;member?:string}>}) {
  const owner=await ownerContext();
  if(!owner)return <main className="kpi-app"><section className="panel"><h1>Åtkomst nekad</h1><a href="/kpi">Tillbaka</a></section></main>;
  const [params, accounts, toolAccess]=await Promise.all([
    searchParams,accountRequest(owner,{action:"list"}),
    owner.db.rpc("hub_dashboard_member_access",{p_tenant_id:owner.tenantId}),
  ]);
  const accessByUser=new Map<string,MemberAccess>((toolAccess.data??[]).map((row:MemberAccess & {user_id:string})=>[row.user_id,row]));
  const members=(accounts.data?.members??[]) as Member[];
  return <KpiDetailShell title="Användare & behörigheter" breadcrumb="Humla / Administration" query="">
    <div className="content" style={{maxWidth:950,margin:"0 auto"}}>
    <p>Välj en användare och styr både datarättigheter och tillgängliga moduler, verktyg och rapporter.</p>
    {accounts.error&&<p role="alert">Användarlistan kunde inte hämtas. Uppdatera sidan för att försöka igen.</p>}
    {params.error&&<p role="alert">{Object.hasOwn(errors,params.error)?errors[params.error]:"Åtgärden kunde inte genomföras."}</p>}
    {params.success&&<p role="status">{params.success==="created"?"Kontot har skapats.":params.success==="email_confirmed"?"E-postadressen har bekräftats.":params.success==="permissions"?"Behörigheterna har sparats.":"Ändringen har sparats."}</p>}
    <section className="panel"><h2>Skapa konto</h2><form action={createAccount} style={{display:"grid",gap:12,maxWidth:440}}>
      <label>Profil<select name="role" defaultValue="supervisor">
        <option value="supervisor">Arbetsledare</option>
        <option value="transport_admin">Transportadministration – transportdokument</option>
      </select></label>
      <label>Namn<input name="name" required maxLength={120}/></label>
      <label>E-postadress<input name="email" type="email" autoComplete="off" required/></label>
      <label>Tillfälligt lösenord (minst 12 tecken)<input name="password" type="password" minLength={12} autoComplete="new-password" required/></label>
      <button className="primary">Skapa konto</button>
    </form></section>
    <section className="panel"><h2>Befintliga användare</h2>
      <p>Öppna en användare. Välj först grundbehörigheter och därefter vilka funktioner personen ska kunna använda.</p>
      {toolAccess.error&&<p role="alert">Behörigheterna kunde inte hämtas. Inga ändringar kan sparas just nu.</p>}
      {(members??[]).map(m=><details key={m.user_id} open={params.member===m.user_id?true:undefined} style={{padding:"12px 0",borderBottom:"1px solid #8884"}}>
      <summary><strong>{m.display_name??"Utan namn"}</strong> · {m.email??"E-post saknas"} · {m.role==="owner"?"Ägare":m.role==="supervisor"?"Arbetsledare":m.role==="transport_admin"?"Transportadministration":m.role} · {m.status==="active"?"Aktiv":"Spärrad"}</summary>
      {m.role==="owner"?<p style={{padding:12}}>Ägaren har full åtkomst och kan inte spärras här.</p>:
        !toolAccess.error&&accessByUser.has(m.user_id)&&<MemberAccessEditor key={m.user_id+JSON.stringify(accessByUser.get(m.user_id))} userId={m.user_id} role={m.role} initial={accessByUser.get(m.user_id)!} action={saveMemberAccess}/>}
      {(m.role==="supervisor"||m.role==="transport_admin")&&<div style={{display:"grid",gap:12,padding:12}}>
        <form action={changeStatus}><input type="hidden" name="id" value={m.user_id}/><input type="hidden" name="status" value={m.status==="active"?"inactive":"active"}/><button>{m.status==="active"?"Spärra konto":"Aktivera konto"}</button></form>
        {m.email&&<div>
          <p>{m.emailConfirmed?"E-post bekräftad":"E-post väntar på bekräftelse"}</p>
          {!m.emailConfirmed&&<form action={confirmEmail}>
            <input type="hidden" name="id" value={m.user_id}/>
            <input type="hidden" name="email" value={m.email}/>
            <p>Bekräfta adressen när du har kontrollerat att den tillhör användaren.</p>
            <button type="submit" className="secondary">Bekräfta e-postadress</button>
          </form>}
        </div>}
        <ForemanPasswordForm accountId={m.user_id} action={resetPassword}/>
      </div>}
    </details>)}</section>
    <p>Områdesbehörigheter styrs fortsatt av Humlas befintliga tilldelningar. Kontoskapandet ger inte automatiskt åtkomst till alla verksamhetsområden.</p>
    </div>
  </KpiDetailShell>;
}
