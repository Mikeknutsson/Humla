alter table public.hub_fill_analyses
  add column source_sha256 text check (source_sha256 ~ '^[0-9a-f]{64}$');

create unique index hub_fill_analyses_general_sha_uq
  on public.hub_fill_analyses (tenant_id, source_sha256)
  where site_id is null and source_sha256 is not null;

alter table public.hub_gmail_attachments
  add column lab_status text check (lab_status in ('pending', 'stored', 'review')),
  add column lab_attempts integer not null default 0,
  add column lab_error text;

create index hub_gmail_lab_pending_idx
  on public.hub_gmail_attachments (connection_id, received_at)
  where lab_status = 'pending';

create function public.hub_queue_gmail_lab_pdf() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'stored' and new.mime_type = 'application/pdf' and new.lab_status is null
    and (coalesce(new.subject, '') ~* '(analystolkare|analysrapport|laboratorierapport|eurofins)'
      or coalesce(new.sender, '') ~* '@([[:alnum:]-]+\.)*eurofins\.'
      or new.filename ~* '(analysrapport|laboratorierapport|eurofins|177-[0-9]{4}-[0-9]{8})') then
    new.lab_status := 'pending';
  end if;
  return new;
end;
$$;
revoke all on function public.hub_queue_gmail_lab_pdf() from public;
create trigger hub_queue_gmail_lab_pdf before insert or update of status
  on public.hub_gmail_attachments for each row execute function public.hub_queue_gmail_lab_pdf();
