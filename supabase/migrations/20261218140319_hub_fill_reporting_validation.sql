
revoke update on public.hub_fill_stages, public.hub_fill_analyses, public.hub_fill_deliveries from authenticated;
grant update(name,area_m2,stripped_on,started_on,completed_on,notified_on,covered_during_season,map_reference,notes) on public.hub_fill_stages to authenticated;
grant update(project_id,origin,sample_date,report_ref,material,lot,lab,accredited,sampler,method,parameters,result,consultation_on,consultation_ref,notes) on public.hub_fill_analyses to authenticated;
grant update(stage_id,analysis_id,project_id,delivered_on,origin,material,tonnes,volume_m3,volume_basis,source_ref,visual_check,contamination_indicated,disposition,reclassification,notes) on public.hub_fill_deliveries to authenticated;
create function public.hub_fill_check_analysis_pdf() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if not exists (select 1 from storage.objects where bucket_id='fill-analyses' and name=new.storage_path) then
  raise exception 'Analysens PDF måste vara uppladdad.';
 end if;
 return new;
end $$;
revoke all on function public.hub_fill_check_analysis_pdf() from public,anon,authenticated;
create trigger hub_fill_check_analysis_pdf before insert on public.hub_fill_analyses for each row execute function public.hub_fill_check_analysis_pdf();
create function public.hub_fill_check_delivery() returns trigger language plpgsql security invoker set search_path='' as $$
declare s public.hub_fill_sites%rowtype; a public.hub_fill_analyses%rowtype; e public.hub_fill_stages%rowtype; used numeric;
begin
 if new.disposition='received' and (not new.visual_check or new.contamination_indicated or new.material='annat') then
  raise exception 'Mottaget kräver godkänd okulär kontroll och tillåtet material. Välj stoppad eller avvisad.';
 end if;
 if new.disposition<>'placed' then return new; end if;
 select * into s from public.hub_fill_sites where id=new.site_id and tenant_id=new.tenant_id for update;
 if s.start_confirmed_on is null or new.delivered_on<s.start_confirmed_on or new.delivered_on>s.valid_until then
  raise exception 'Bekräftat startdatum/giltighet saknas för utfyllnad. Registrera som historisk eller stoppad.';
 end if;
 if s.previous_volume_m3 is null or btrim(s.volume_basis_reference)='' then
  raise exception 'Volymbasen måste först bekräftas.';
 end if;
 if new.volume_m3 is null or new.volume_m3<=0 or btrim(new.volume_basis)='' then
  raise exception 'Ange volym i m³ samt mät- eller omräkningsunderlag.';
 end if;
 select coalesce(sum(volume_m3),0) into used from public.hub_fill_deliveries where site_id=new.site_id and tenant_id=new.tenant_id and disposition='placed' and id<>new.id;
 if used+s.previous_volume_m3+new.volume_m3>s.volume_limit_m3 then
  raise exception 'Den bekräftade volymgränsen skulle överskridas.';
 end if;
 select * into e from public.hub_fill_stages where id=new.stage_id and site_id=new.site_id and tenant_id=new.tenant_id;
 if e.id is null or e.notified_on is null or e.notified_on>new.delivered_on or new.delivered_on<e.started_on or (e.completed_on is not null and new.delivered_on>e.completed_on) then
  raise exception 'Välj en dokumenterad och anmäld etapp som gäller på leveransdagen.';
 end if;
 if new.analysis_id is not null then
  select * into a from public.hub_fill_analyses where id=new.analysis_id and tenant_id=new.tenant_id and site_id=new.site_id;
  if a.id is null or a.result<>'km' or a.consultation_on is null or a.consultation_on>new.delivered_on or not a.accredited or btrim(a.sampler)='' or btrim(a.method)='' or btrim(a.parameters)='' then
   raise exception 'Analysen saknar bedömning inom KM, dokumenterad provtagning eller föregående samråd.';
  end if;
  if a.project_id is not null and new.project_id is distinct from a.project_id then
   raise exception 'Analysens verifierade ursprungsprojekt måste matcha leveransen.';
  end if;
 elsif btrim(s.sampling_reference)='' or btrim(new.notes)='' then
  raise exception 'Utan analys krävs en bekräftad provtagningsrutin och dokumenterad bedömning för lasset.';
 end if;
 return new;
end $$;
revoke all on function public.hub_fill_check_delivery() from public,anon,authenticated;
create trigger hub_fill_check_delivery before insert or update on public.hub_fill_deliveries for each row execute function public.hub_fill_check_delivery();
