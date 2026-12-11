-- Apply this migration (after 20261210120000_contact_rate_and_notice_hold.sql) BEFORE deploying the code that reads these columns.

-- Binds the Cal.com OAuth flow to the browser that started it; null for states created before this change.
alter table public.clinic_oauth_states add column if not exists nonce_hash text;

-- Payment-invite emails need a manual approval by Orkesta. Clinics that already send them keep working.
alter table public.clinics add column if not exists invite_approved boolean not null default false;
update public.clinics set invite_approved = true where invite_enabled = true;

-- Survey links expire 30 days after the survey row is created.
alter table public.clinic_surveys add column if not exists expires_at timestamptz;
update public.clinic_surveys set expires_at = now() + interval '30 days' where responded_at is null and expires_at is null;
alter table public.clinic_surveys alter column expires_at set default now() + interval '30 days';
