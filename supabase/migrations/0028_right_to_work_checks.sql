-- Manager's Home Office right to work check: the document downloaded from the Home Office, kept apart
-- from staff uploads, and which share code was checked. A share code that differs from
-- rtw_checked_code (a new one from the officer) is waiting to be checked.
alter table public.vetting_files add column rtw_check_paths text[] not null default '{}';
alter table public.vetting_files add column rtw_checked_code text;
update public.vetting_files set rtw_checked_code = rtw_share_code where rtw_checked_on is not null and rtw_share_code <> '';
