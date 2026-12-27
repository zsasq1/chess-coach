/** Создание таблиц. Команды безопасно выполнять повторно. */
export const TABLES = [
  `create table if not exists games (
    id text primary key,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    player_color text not null,
    level integer not null,
    start_fen text not null,
    moves jsonb not null default '[]',
    chat jsonb not null default '[]',
    outcome text,
    reason text,
    opening text,
    accuracy double precision,
    summary jsonb
  )`,
  // Характер появился, когда партии уже были: прежние остаются обычными.
  `alter table games add column if not exists style text not null default 'normal'`,
  // Оба поля пусты — партия с тренером.
  `alter table games add column if not exists bot text`,
  `alter table games add column if not exists friend jsonb`,
  `create index if not exists games_updated_at on games (updated_at desc)`,
  `create table if not exists puzzles (
    id serial primary key,
    game_id text not null,
    fen text not null unique,
    solution jsonb not null,
    accepted jsonb not null,
    played text not null,
    note text not null,
    stage integer not null default 0,
    solved integer not null default 0,
    failed integer not null default 0,
    due_at timestamptz not null default now(),
    created_at timestamptz not null default now()
  )`,
  `create table if not exists lesson_progress (
    theme text not null,
    puzzle_id text not null,
    solved boolean not null,
    attempts integer not null default 1,
    updated_at timestamptz not null default now(),
    primary key (theme, puzzle_id)
  )`,
  `create table if not exists level_progress (
    id integer primary key,
    data jsonb not null,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists skill_progress (id integer primary key, data jsonb not null)`,
  `create table if not exists training_progress (id text primary key, data jsonb not null)`,
  `create table if not exists settings (id integer primary key, data jsonb not null)`,
  `create table if not exists llm_usage (
    day date primary key,
    cost double precision not null default 0,
    calls integer not null default 0
  )`,
  `create table if not exists login_attempts (
    id serial primary key,
    ip text not null,
    at timestamptz not null default now()
  )`,
];
