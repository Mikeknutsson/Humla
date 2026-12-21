select cron.schedule('partner-settlement-pdf-import','4-59/5 * * * *',$job$
 select net.http_post(
  url:='https://vuurtaafxvevbhdzgttq.supabase.co/functions/v1/partner-settlement-pdf-import',
  headers:=jsonb_build_object('Content-Type','application/json','x-humla-worker-key',(select decrypted_secret from vault.decrypted_secrets where name='humla_worker_key' limit 1)),
  body:='{}'::jsonb,timeout_milliseconds:=120000
 );
$job$);
