-- Mediapopulaire — schéma initial Supabase
-- À exécuter une seule fois dans Supabase > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.articles (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 8 and 120),
  category text not null check (category in ('Société','Environnement','Culture','Sciences','International','Économie','Sport')),
  excerpt text not null check (char_length(excerpt) between 20 and 320),
  body text not null check (char_length(body) between 80 and 20000),
  author_name text check (author_name is null or char_length(author_name) <= 60),
  source_name text check (source_name is null or char_length(source_name) <= 140),
  source_url text,
  image_url text,
  image_alt text check (image_alt is null or char_length(image_alt) <= 180),
  quoted_context boolean not null default false,
  flagged_terms text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','published','rejected')),
  review_token_hash text unique,
  review_expires_at timestamptz,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint source_url_https check (source_url is null or source_url ~ '^https://'),
  constraint image_url_https check (image_url is null or image_url ~ '^https://')
);

create index if not exists articles_public_feed_idx
  on public.articles (created_at desc)
  where status = 'published';

alter table public.articles enable row level security;

-- Seuls les articles publiés sont lisibles depuis le navigateur.
drop policy if exists "Published articles are public" on public.articles;
create policy "Published articles are public"
  on public.articles for select
  to anon, authenticated
  using (status = 'published');

-- Aucun droit d'écriture n'est donné aux visiteurs. Les Edge Functions
-- écrivent avec la clé service_role conservée dans les secrets Supabase.
revoke all on public.articles from anon, authenticated;
grant select (id, title, category, excerpt, body, author_name, source_name, source_url, image_url, image_alt, created_at)
  on public.articles to anon, authenticated;

-- Anti-spam : cinq propositions par heure et par empreinte IP (hachée côté serveur).
create table if not exists public.article_submission_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null,
  submission_count integer not null default 0
);
alter table public.article_submission_limits enable row level security;
revoke all on public.article_submission_limits from anon, authenticated;

create or replace function public.consume_article_submission(p_ip_hash text, p_limit integer default 5)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_window timestamptz := clock_timestamp();
  current_count integer;
begin
  if p_ip_hash is null or length(p_ip_hash) < 32 then
    return false;
  end if;

  insert into public.article_submission_limits as limits(ip_hash, window_started_at, submission_count)
  values (p_ip_hash, current_window, 1)
  on conflict (ip_hash) do update set
    window_started_at = case
      when limits.window_started_at < current_window - interval '1 hour'
        then current_window
      else limits.window_started_at
    end,
    submission_count = case
      when limits.window_started_at < current_window - interval '1 hour'
        then 1
      else limits.submission_count + 1
    end
  returning submission_count into current_count;

  return current_count <= greatest(1, least(p_limit, 10));
end;
$$;

revoke all on function public.consume_article_submission(text, integer) from public, anon, authenticated;
grant execute on function public.consume_article_submission(text, integer) to service_role;
