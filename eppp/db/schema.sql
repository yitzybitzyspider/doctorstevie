-- EPPP study guide: database schema (Postgres / Supabase).
-- Everything is readable only by signed-in users whose email is on the allow-list.
-- Content is written by the project owner (service role), never from the browser.

create table if not exists allowed_users (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);
alter table allowed_users enable row level security;  -- no policies: not readable from the browser

create or replace function is_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from allowed_users where email = lower(auth.jwt() ->> 'email'));
$$;

-- ---------- Reference material (the Markdown sources) ----------
create table if not exists documents (
  id text primary key,                 -- e.g. notes/chapter-05-treatment-and-intervention
  title text not null,
  kind text not null,                  -- notes | textbook | practice-test | flashcards | cheat-sheet | audio-transcript
  source_path text,                    -- where the original file lives
  markdown text not null,
  word_count int,
  updated_at timestamptz not null default now()
);

-- ---------- Content bank ----------
create table if not exists chapters (
  id text primary key,
  number int,
  title text not null,
  domain text not null,                -- EPPP content domain id, see data/domains.json
  sort int not null default 0
);

create table if not exists sections (
  id text primary key,
  chapter_id text not null references chapters on delete cascade,
  title text not null,
  sort int not null default 0
);

create table if not exists concepts (
  id text primary key,
  section_id text not null references sections on delete cascade,
  title text not null,
  summary text,
  explain text,
  explain_alt jsonb not null default '[]',
  confusions jsonb not null default '[]',
  related jsonb not null default '[]',
  source_doc text references documents on delete set null,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists items (
  id text primary key,
  type text not null check (type in ('flashcard','cloze','match','order','mcq','own_words','explain','compare','connect')),
  concept_ids text[] not null,         -- first entry is the primary concept
  body jsonb not null,                 -- type-specific fields, see eppp/README.md
  knowledge_statement text,            -- ASPPB KN code the item was written to
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists items_concepts on items using gin (concept_ids);

-- ---------- Progress, one set of rows per user ----------
create table if not exists settings (
  user_id uuid primary key references auth.users on delete cascade default auth.uid(),
  data jsonb not null default '{}'
);

create table if not exists cards (
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  item_id text not null,
  due timestamptz not null,
  ivl int not null,
  ease real not null,
  reps int not null,
  lapses int not null,
  last timestamptz not null,
  primary key (user_id, item_id)
);

create table if not exists attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  t timestamptz not null default now(),
  item_id text not null,
  grade smallint not null check (grade between 0 and 3),
  ms int,
  mode text,
  guessed boolean not null default false,
  answer_text text
);
create index if not exists attempts_user_time on attempts (user_id, t);

create table if not exists exams (
  id text not null,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  kind text not null,
  title text not null,
  started_at timestamptz not null,
  finished_at timestamptz,             -- null while the exam is in progress
  detail jsonb not null,               -- questions, picks, flags, per-section scores
  primary key (user_id, id)
);

create table if not exists flags (
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  concept_id text not null,
  t timestamptz not null default now(),
  primary key (user_id, concept_id)
);

create table if not exists notes (
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  concept_id text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, concept_id)
);

-- ---------- Row-level security ----------
do $$
declare t text;
begin
  foreach t in array array['documents','chapters','sections','concepts','items'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists read_allowed on %I', t);
    execute format('create policy read_allowed on %I for select to authenticated using (is_allowed())', t);
  end loop;
  foreach t in array array['settings','cards','attempts','exams','flags','notes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists own_rows on %I', t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = auth.uid() and is_allowed()) with check (user_id = auth.uid() and is_allowed())', t);
  end loop;
end $$;
