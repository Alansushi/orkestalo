-- Calidad de la medición compartida: dispositivo, país, bandera de prueba, conteo de rechazos y totales sin atribución.
-- Es aditiva: ningún dato existente cambia. Aplicar ANTES de publicar el servidor que escribe estas columnas;
-- si el servidor se publica primero, los inserts con device/country/is_test fallan y se pierden eventos.

alter table public.measurement_events
  add column device text check (device in ('mobile','tablet','desktop')),
  add column country text check (country ~ '^[A-Z]{2}$'),
  add column is_test boolean not null default false;

-- Las vistas existentes excluyen las pruebas internas. Mismas columnas y mismo orden que antes.
create or replace view public.measurement_event_daily with (security_invoker = true) as
select site_id, (occurred_at at time zone 'America/Mexico_City')::date as day,
  count(*) filter (where name = 'page_view') as page_views,
  count(distinct session_id) filter (where name = 'page_view') as visits,
  count(*) filter (where name = 'contact_click') as contact_clicks,
  count(*) filter (where name = 'form_submit') as form_submits,
  count(*) filter (where name = 'quote_draft') as quote_drafts,
  count(*) filter (where name = 'form_error') as form_errors
from public.measurement_events
where not is_test
group by site_id, (occurred_at at time zone 'America/Mexico_City')::date;

create or replace view public.measurement_source_daily with (security_invoker = true) as
select site_id, (occurred_at at time zone 'America/Mexico_City')::date as day,
  coalesce(utm_source, referrer_host, 'directo') as source,
  coalesce(utm_medium, '') as medium,
  coalesce(utm_campaign, '') as campaign,
  count(distinct session_id) filter (where name = 'page_view') as visits,
  count(*) filter (where name = 'contact_click') as contact_clicks,
  count(*) filter (where name = 'form_submit') as form_submits
from public.measurement_events
where not is_test
group by site_id, (occurred_at at time zone 'America/Mexico_City')::date,
  coalesce(utm_source, referrer_host, 'directo'), coalesce(utm_medium, ''), coalesce(utm_campaign, '');

create or replace view public.measurement_action_daily with (security_invoker = true) as
select site_id, (occurred_at at time zone 'America/Mexico_City')::date as day,
  path, name, coalesce(label, '') as label, count(*) as events
from public.measurement_events
where not is_test
group by site_id, (occurred_at at time zone 'America/Mexico_City')::date, path, name, coalesce(label, '');

create or replace view public.measurement_channel_daily with (security_invoker = true) as
select site_id, (occurred_at at time zone 'America/Mexico_City')::date as day,
  channel, count(*) as clicks
from public.measurement_events
where name = 'contact_click' and channel is not null and not is_test
group by site_id, (occurred_at at time zone 'America/Mexico_City')::date, channel;

create or replace view public.measurement_funnel with (security_invoker = true) as
with first_visit as (
  select distinct on (site_id, attribution_ref) site_id, attribution_ref, session_id,
    occurred_at, utm_source, utm_medium, utm_campaign, referrer_host
  from public.measurement_events
  where name = 'page_view' and attribution_ref is not null and not is_test
  order by site_id, attribution_ref, occurred_at
)
select v.site_id, (v.occurred_at at time zone 'America/Mexico_City')::date as day,
  coalesce(v.utm_source, v.referrer_host, 'directo') as source,
  coalesce(v.utm_medium, '') as medium, coalesce(v.utm_campaign, '') as campaign,
  count(distinct v.session_id) as visits,
  count(distinct c.key) filter (where c.event = 'booking_created') as bookings,
  count(distinct c.key) filter (where c.event = 'payment_approved') as approved_payments,
  count(distinct c.key) filter (where c.event = 'appointment_confirmed') as confirmed_appointments
from first_visit v
left join public.measurement_conversions c on c.site_id = v.site_id and c.attribution_ref = v.attribution_ref
group by v.site_id, (v.occurred_at at time zone 'America/Mexico_City')::date,
  coalesce(v.utm_source, v.referrer_host, 'directo'), coalesce(v.utm_medium, ''), coalesce(v.utm_campaign, '');

create or replace view public.measurement_page_30d with (security_invoker = true) as
select site_id, path,
  count(*) as page_views,
  count(distinct session_id) as visits
from public.measurement_events
where name = 'page_view' and not is_test and occurred_at >= now() - interval '30 days'
group by site_id, path;

create or replace view public.measurement_transition_30d with (security_invoker = true) as
with ordered as (
  select site_id, session_id, occurred_at, path as to_path, page_order,
    lag(path) over (partition by site_id, session_id order by page_order, event_id) as from_path,
    lag(page_order) over (partition by site_id, session_id order by page_order, event_id) as from_order
  from public.measurement_events
  where name = 'page_view' and page_order is not null and not is_test
)
select site_id, from_path, to_path, count(*) as transitions
from ordered
where from_path is not null and page_order = from_order + 1
  and occurred_at >= now() - interval '30 days'
group by site_id, from_path, to_path;

-- Vistas nuevas para los reportes por cliente. Solo las lee service_role.
create view public.measurement_device_daily with (security_invoker = true) as
select site_id, (occurred_at at time zone 'America/Mexico_City')::date as day,
  coalesce(device, 'sin_dato') as device,
  count(distinct session_id) filter (where name = 'page_view') as visits,
  count(*) filter (where name = 'contact_click') as contact_clicks,
  count(*) filter (where name = 'agenda_click') as agenda_clicks
from public.measurement_events
where not is_test
group by site_id, (occurred_at at time zone 'America/Mexico_City')::date, coalesce(device, 'sin_dato');
revoke all on public.measurement_device_daily from public, anon, authenticated;
grant select on public.measurement_device_daily to service_role;

create view public.measurement_country_daily with (security_invoker = true) as
select site_id, (occurred_at at time zone 'America/Mexico_City')::date as day,
  coalesce(country, 'sin_dato') as country,
  count(distinct session_id) filter (where name = 'page_view') as visits
from public.measurement_events
where not is_test
group by site_id, (occurred_at at time zone 'America/Mexico_City')::date, coalesce(country, 'sin_dato');
revoke all on public.measurement_country_daily from public, anon, authenticated;
grant select on public.measurement_country_daily to service_role;

-- Eventos rechazados: el servidor solo cuenta por sitio, día y motivo; nunca guarda el contenido.
create table public.measurement_rejections (
  site_id uuid not null references public.measurement_sites(id) on delete cascade,
  day date not null,
  reason text not null check (reason in ('invalid_payload','not_authorized')),
  total integer not null default 1 check (total > 0),
  primary key (site_id, day, reason)
);
alter table public.measurement_rejections enable row level security;
revoke all on public.measurement_rejections from public, anon, authenticated;
grant all on public.measurement_rejections to service_role;

create function public.measurement_count_rejection(p_slug text, p_reason text) returns void
language sql security invoker set search_path = '' as $$
  insert into public.measurement_rejections (site_id, day, reason)
  select id, (now() at time zone 'America/Mexico_City')::date, p_reason
  from public.measurement_sites where slug = p_slug
  on conflict (site_id, day, reason) do update set total = public.measurement_rejections.total + 1;
$$;
revoke execute on function public.measurement_count_rejection(text, text) from public, anon, authenticated;
grant execute on function public.measurement_count_rejection(text, text) to service_role;

-- Conversiones verificadas sin atribución: permiten contar el total real aunque no haya referencia de sesión consentida.
alter table public.measurement_conversions alter column attribution_ref drop not null;
create view public.measurement_conversion_daily with (security_invoker = true) as
select site_id, (occurred_at at time zone 'America/Mexico_City')::date as day, event,
  count(*) as total,
  count(*) filter (where attribution_ref is not null) as attributed
from public.measurement_conversions
group by site_id, (occurred_at at time zone 'America/Mexico_City')::date, event;
revoke all on public.measurement_conversion_daily from public, anon, authenticated;
grant select on public.measurement_conversion_daily to service_role;
