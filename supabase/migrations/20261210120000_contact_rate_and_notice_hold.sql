-- Apply this migration BEFORE deploying the code that uses notice_held or claim_request_rate.

-- Marks inquiries received during a global flood so the retry cron sends them as one digest.
alter table public.inquiries add column if not exists notice_held boolean not null default false;

-- Per-client fixed-window counters. client_hash is a keyed hash; raw IPs are never stored.
create table public.request_rate (
  bucket text not null,
  client_hash text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (bucket, client_hash, window_start)
);
alter table public.request_rate enable row level security;
revoke all on public.request_rate from public, anon, authenticated;
grant select, insert, update, delete on public.request_rate to service_role;

create function public.claim_request_rate(p_bucket text, p_client_hash text, p_window_seconds integer, p_limit integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  current_count integer;
begin
  insert into public.request_rate (bucket, client_hash, window_start, count)
  values (p_bucket, p_client_hash, current_window, 1)
  on conflict on constraint request_rate_pkey do update set count = public.request_rate.count + 1
  returning count into current_count;
  -- Opportunistic cleanup keeps the table bounded without a dedicated job.
  if random() < 0.02 then
    delete from public.request_rate where window_start < now() - interval '24 hours';
  end if;
  return current_count <= p_limit;
end;
$$;
revoke all on function public.claim_request_rate(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_request_rate(text, text, integer, integer) to service_role;
