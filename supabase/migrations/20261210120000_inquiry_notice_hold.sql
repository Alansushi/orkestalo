-- Marks inquiries received during a flood so the retry cron skips them.
-- Apply this migration BEFORE deploying the code that writes/reads notice_held.
alter table public.inquiries add column if not exists notice_held boolean not null default false;
