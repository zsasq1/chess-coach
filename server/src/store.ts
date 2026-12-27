import type { Challenge, ChallengeOptions, Color, EndReason, Friend, Me, Person } from "../../lib/friends/protocol";
import { START_RATING } from "./rules";

/** Всё, что сервер помнит. Запросы синхронные: пока идёт обработка сообщения, ничего другого не происходит. */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
  rating INTEGER NOT NULL, games INTEGER NOT NULL, seen INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS keys (hash TEXT PRIMARY KEY, person TEXT NOT NULL, used INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS codes (person TEXT PRIMARY KEY, hash TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS present (person TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS friends (person TEXT, friend TEXT, since INTEGER NOT NULL, PRIMARY KEY (person, friend)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS invites (sender TEXT, target TEXT, at INTEGER NOT NULL, PRIMARY KEY (sender, target)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS invites_target ON invites (target);
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY, sender TEXT NOT NULL, target TEXT NOT NULL, base INTEGER NOT NULL, inc INTEGER NOT NULL,
  color TEXT NOT NULL, rated INTEGER NOT NULL, at INTEGER NOT NULL, rematch_of TEXT, agreed INTEGER, UNIQUE (sender, target)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS challenges_target ON challenges (target);
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY, white TEXT NOT NULL, black TEXT NOT NULL, base INTEGER NOT NULL, inc INTEGER NOT NULL, rated INTEGER NOT NULL,
  w_rating INTEGER NOT NULL, b_rating INTEGER NOT NULL, started INTEGER NOT NULL,
  moves TEXT NOT NULL, w_ms INTEGER NOT NULL, b_ms INTEGER NOT NULL, turn_at INTEGER NOT NULL, due INTEGER NOT NULL,
  draw TEXT, w_asked INTEGER NOT NULL, b_asked INTEGER NOT NULL, w_away INTEGER, b_away INTEGER,
  over_at INTEGER, winner TEXT, reason TEXT, w_after INTEGER, b_after INTEGER
);
CREATE INDEX IF NOT EXISTS games_white ON games (white, over_at);
CREATE INDEX IF NOT EXISTS games_black ON games (black, over_at);
CREATE INDEX IF NOT EXISTS games_running ON games (started) WHERE over_at IS NULL;
CREATE TABLE IF NOT EXISTS scores (
  person TEXT, rival TEXT, won INTEGER NOT NULL, lost INTEGER NOT NULL, drawn INTEGER NOT NULL, PRIMARY KEY (person, rival)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS salts (day INTEGER PRIMARY KEY, salt TEXT NOT NULL);
`;

export type Player = Me & { seen: number };
export type GameRow = {
  id: string; white: string; black: string; base: number; inc: number; rated: number;
  w_rating: number; b_rating: number; started: number;
  /** Ходы через пробел. */
  moves: string;
  w_ms: number; b_ms: number;
  /** Когда начался этот ход. */
  turn_at: number;
  /** Когда партия закончится сама: упадёт флажок или выйдет минута на первый ход. */
  due: number;
  draw: Color | null;
  /** После скольких своих ходов игрок последний раз предлагал ничью: одно предложение на ход. */
  w_asked: number; b_asked: number;
  w_away: number | null; b_away: number | null;
  over_at: number | null; winner: Color | null; reason: EndReason | null; w_after: number | null; b_after: number | null;
};
type ChallengeRow = { id: string; sender: string; target: string; base: number; inc: number; color: Color | "random"; rated: number; at: number; rematch_of: string | null; /** Когда вызов приняли, не дождавшись вызвавшего. */ agreed: number | null };

export class Store {
  constructor(private readonly sql: SqlStorage) {
    sql.exec(SCHEMA);
    // Таблица могла появиться раньше этого столбца.
    if (!this.all<{ name: string }>("PRAGMA table_info(challenges)").some(({ name }) => name === "agreed")) sql.exec("ALTER TABLE challenges ADD COLUMN agreed INTEGER");
  }

  private all<Row extends Record<string, SqlStorageValue>>(query: string, ...values: SqlStorageValue[]): Row[] {
    return this.sql.exec<Row>(query, ...values).toArray();
  }
  private first<Row extends Record<string, SqlStorageValue>>(query: string, ...values: SqlStorageValue[]): Row | null {
    return this.all<Row>(query, ...values)[0] ?? null;
  }
  private run(query: string, ...values: SqlStorageValue[]): void {
    this.sql.exec(query, ...values);
  }

  // Игроки и вход

  player(id: string): Player | null {
    return this.first<Player>("SELECT id, name, rating, games, seen FROM players WHERE id = ?", id);
  }
  person(id: string): Person {
    const { name, rating } = this.player(id)!;
    return { id, name, rating };
  }
  byName(nameKey: string): string | null {
    return this.first<{ id: string }>("SELECT id FROM players WHERE name_key = ?", nameKey)?.id ?? null;
  }
  addPlayer(id: string, name: string, nameKey: string, now: number): void {
    this.run("INSERT INTO players VALUES (?, ?, ?, ?, 0, ?)", id, name, nameKey, START_RATING, now);
  }
  rename(id: string, name: string, nameKey: string): void {
    this.run("UPDATE players SET name = ?, name_key = ? WHERE id = ?", name, nameKey, id);
  }
  rate(id: string, rating: number): void {
    this.run("UPDATE players SET rating = ?, games = games + 1 WHERE id = ?", rating, id);
  }

  /** Чей это ключ. Заодно отмечает, что устройством пользуются, но не чаще раза в день. */
  byKey(hash: string, now: number): string | null {
    const key = this.first<{ person: string; used: number }>("SELECT person, used FROM keys WHERE hash = ?", hash);
    if (key && now - key.used > 24 * 60 * 60_000) this.run("UPDATE keys SET used = ? WHERE hash = ?", now, hash);
    return key?.person ?? null;
  }
  /** Устройств у игрока не больше десяти: вытесняется то, которым давно не пользовались. */
  addKey(hash: string, person: string, now: number): void {
    const old = this.all<{ hash: string }>("SELECT hash FROM keys WHERE person = ? ORDER BY used DESC LIMIT -1 OFFSET 9", person);
    for (const key of old) this.run("DELETE FROM keys WHERE hash = ?", key.hash);
    this.run("INSERT INTO keys VALUES (?, ?, ?)", hash, person, now);
  }
  setCode(person: string, hash: string, until: number): void {
    this.run("INSERT OR REPLACE INTO codes VALUES (?, ?, ?)", person, hash, until);
  }
  /** Код одноразовый: найденный сразу стирается. */
  takeCode(hash: string, now: number): string | null {
    const code = this.first<{ person: string }>("SELECT person FROM codes WHERE hash = ? AND until > ?", hash, now);
    if (code) this.run("DELETE FROM codes WHERE person = ?", code.person);
    return code?.person ?? null;
  }

  /** Сколько раз это уже было за срок; until — когда счёт начнётся заново. */
  count(key: string, now: number): number {
    return this.first<{ count: number }>("SELECT count FROM limits WHERE key = ? AND until > ?", key, now)?.count ?? 0;
  }
  hit(key: string, now: number, period: number): number {
    this.run("DELETE FROM limits WHERE until <= ?", now);
    this.run("INSERT INTO limits VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET count = count + 1", key, now + period);
    return this.count(key, now);
  }
  /** Соль для адресов. Каждый день новая, старая стирается: по записям нельзя узнать, с какого адреса кто заходил. */
  salt(now: number, fresh: () => string): string {
    const day = Math.floor(now / (24 * 60 * 60_000));
    const known = this.first<{ salt: string }>("SELECT salt FROM salts WHERE day = ?", day);
    if (known) return known.salt;
    const salt = fresh();
    this.run("DELETE FROM salts");
    this.run("INSERT INTO salts VALUES (?, ?)", day, salt);
    return salt;
  }

  // Кто на связи: по этой таблице сервер после перезапуска узнаёт, кто пропал

  present(): string[] {
    return this.all<{ person: string }>("SELECT person FROM present").map(({ person }) => person);
  }
  arrive(person: string, now: number): void {
    this.run("INSERT OR IGNORE INTO present VALUES (?)", person);
    this.run("UPDATE players SET seen = ? WHERE id = ?", now, person);
  }
  /** Возвращает false, если игрока и так не было. */
  leave(person: string, at: number): boolean {
    if (!this.first("SELECT person FROM present WHERE person = ?", person)) return false;
    this.run("DELETE FROM present WHERE person = ?", person);
    this.run("UPDATE players SET seen = max(seen, ?) WHERE id = ?", at, person);
    return true;
  }

  // Друзья и приглашения

  friendIds(person: string): string[] {
    return this.all<{ friend: string }>("SELECT friend FROM friends WHERE person = ?", person).map(({ friend }) => friend);
  }
  areFriends(a: string, b: string): boolean {
    return this.first("SELECT friend FROM friends WHERE person = ? AND friend = ?", a, b) !== null;
  }
  /** Друзья для списка; online и playing дописывает тот, кто знает соединения. */
  friends(person: string): Omit<Friend, "online" | "playing">[] {
    type Row = Person & { seen: number; won: number; lost: number; drawn: number };
    return this.all<Row>(
      `SELECT p.id, p.name, p.rating, p.seen, ifnull(s.won, 0) AS won, ifnull(s.lost, 0) AS lost, ifnull(s.drawn, 0) AS drawn
       FROM friends f JOIN players p ON p.id = f.friend LEFT JOIN scores s ON s.person = f.person AND s.rival = f.friend
       WHERE f.person = ? ORDER BY f.since`, person,
    ).map(({ won, lost, drawn, ...friend }) => ({ ...friend, score: { won, lost, drawn } }));
  }
  befriend(a: string, b: string, now: number): void {
    this.run("DELETE FROM invites WHERE (sender = ? AND target = ?) OR (sender = ? AND target = ?)", a, b, b, a);
    this.run("INSERT OR IGNORE INTO friends VALUES (?, ?, ?), (?, ?, ?)", a, b, now, b, a, now);
  }
  unfriend(a: string, b: string): void {
    this.run("DELETE FROM friends WHERE (person = ? AND friend = ?) OR (person = ? AND friend = ?)", a, b, b, a);
    this.run("DELETE FROM challenges WHERE (sender = ? AND target = ?) OR (sender = ? AND target = ?)", a, b, b, a);
  }
  isInvited(sender: string, target: string): boolean {
    return this.first("SELECT at FROM invites WHERE sender = ? AND target = ?", sender, target) !== null;
  }
  invite(sender: string, target: string, now: number): void {
    this.run("INSERT INTO invites VALUES (?, ?, ?)", sender, target, now);
  }
  uninvite(sender: string, target: string): void {
    this.run("DELETE FROM invites WHERE sender = ? AND target = ?", sender, target);
  }
  requests(person: string): Person[] {
    return this.all<Person>("SELECT p.id, p.name, p.rating FROM invites i JOIN players p ON p.id = i.sender WHERE i.target = ? ORDER BY i.at DESC", person);
  }
  sent(person: string): Person[] {
    return this.all<Person>("SELECT p.id, p.name, p.rating FROM invites i JOIN players p ON p.id = i.target WHERE i.sender = ? ORDER BY i.at DESC", person);
  }

  // Вызовы

  private toChallenge({ sender, target, base, inc, rated, rematch_of, agreed, ...row }: ChallengeRow): Challenge {
    return { ...row, time: { base, inc }, rated: rated === 1, from: this.person(sender), to: this.person(target), rematchOf: rematch_of, accepted: agreed !== null };
  }
  /** Вызовы игрока — ему и от него, кроме просроченных. */
  challenges(person: string, after: number): Challenge[] {
    return this.all<ChallengeRow>("SELECT * FROM challenges WHERE (sender = ? OR target = ?) AND at > ? ORDER BY at", person, person, after).map((row) => this.toChallenge(row));
  }
  challenge(id: string, after: number): Challenge | null {
    const row = this.first<ChallengeRow>("SELECT * FROM challenges WHERE id = ? AND at > ?", id, after);
    return row && this.toChallenge(row);
  }
  rematchFrom(sender: string, target: string, game: string, after: number): Challenge | null {
    const row = this.first<ChallengeRow>("SELECT * FROM challenges WHERE sender = ? AND target = ? AND rematch_of = ? AND at > ?", sender, target, game, after);
    return row && this.toChallenge(row);
  }
  /** На одного друга — один вызов: новый заменяет прежний. */
  addChallenge(id: string, sender: string, target: string, { time, color, rated }: ChallengeOptions, rematchOf: string | null, now: number): void {
    this.dropChallenges("sender = ? AND target = ?", sender, target);
    this.run("INSERT INTO challenges (id, sender, target, base, inc, color, rated, at, rematch_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, sender, target, time.base, time.inc, color, Number(rated), now, rematchOf);
  }
  agree(id: string, now: number): void {
    this.run("UPDATE challenges SET agreed = ? WHERE id = ?", now, id);
  }
  /** Согласие, данное давно, больше не считается: человек уже занят другим, и партия застала бы его врасплох. */
  forgetAgreed(before: number): void {
    this.run("UPDATE challenges SET agreed = NULL WHERE agreed <= ?", before);
  }
  /** Удаляет вызовы и возвращает всех, у кого из-за этого изменился список. */
  private dropChallenges(where: string, ...values: SqlStorageValue[]): string[] {
    return this.all<{ sender: string; target: string }>(`DELETE FROM challenges WHERE ${where} RETURNING sender, target`, ...values)
      .flatMap(({ sender, target }) => [sender, target]);
  }
  removeChallenge(id: string): void {
    this.dropChallenges("id = ?", id);
  }
  clearChallenges(person: string): string[] {
    return this.dropChallenges("sender = ? OR target = ?", person, person);
  }
  expireChallenges(before: number): string[] {
    return this.dropChallenges("at <= ?", before);
  }
  oldestChallenge(): number {
    return this.first<{ at: number | null }>("SELECT min(at) AS at FROM challenges")?.at ?? Infinity;
  }

  // Партии

  game(id: string): GameRow | null {
    return this.first<GameRow>("SELECT * FROM games WHERE id = ?", id);
  }
  running(person: string): GameRow | null {
    return this.first<GameRow>("SELECT * FROM games WHERE (white = ? AND over_at IS NULL) OR (black = ? AND over_at IS NULL)", person, person);
  }
  /** Идущие партии. Их немного, а законченных копится сколько угодно, поэтому только по своему списку. */
  allRunning(): { id: string; white: string; black: string; due: number }[] {
    return this.all("SELECT id, white, black, due FROM games INDEXED BY games_running WHERE over_at IS NULL");
  }
  addGame(game: GameRow): void {
    const names = Object.keys(game);
    this.run(`INSERT INTO games (${names.join()}) VALUES (${names.map(() => "?").join()})`, ...Object.values(game));
  }
  /** Ход, ничья, обрыв. Конец партии пишется отдельно: иначе каждый ход переписывал бы ещё и списки законченных. */
  saveGame(game: GameRow): void {
    this.run(
      "UPDATE games SET moves = ?, w_ms = ?, b_ms = ?, turn_at = ?, due = ?, draw = ?, w_asked = ?, b_asked = ?, w_away = ?, b_away = ? WHERE id = ?",
      game.moves, game.w_ms, game.b_ms, game.turn_at, game.due, game.draw, game.w_asked, game.b_asked, game.w_away, game.b_away, game.id,
    );
  }
  finishGame(game: GameRow): void {
    this.saveGame(game);
    this.run(
      "UPDATE games SET over_at = ?, winner = ?, reason = ?, w_after = ?, b_after = ? WHERE id = ?",
      game.over_at, game.winner, game.reason, game.w_after, game.b_after, game.id,
    );
  }
  /** Законченные партии после этого времени, последние limit штук, от новых к старым. */
  private finished(person: string, after: number, limit: number, reasons = ""): GameRow[] {
    return this.all<GameRow>(
      `SELECT * FROM games WHERE ((white = ? AND over_at > ?) OR (black = ? AND over_at > ?)) ${reasons} ORDER BY over_at DESC LIMIT ?`,
      person, after, person, after, limit,
    );
  }
  lastFinished(person: string, after: number): GameRow | null {
    return this.finished(person, after, 1)[0] ?? null;
  }
  /** Не больше ста последних, от старых к новым. Отменённые не в счёт. */
  archive(person: string, after: number): GameRow[] {
    return this.finished(person, after, 100, "AND reason != 'aborted'").reverse();
  }
  /** score — 1, 0.5 или 0 для первого игрока. */
  addScore(person: string, rival: string, score: number): void {
    this.run(
      `INSERT INTO scores VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (person, rival) DO UPDATE SET won = won + excluded.won, lost = lost + excluded.lost, drawn = drawn + excluded.drawn`,
      person, rival, Number(score === 1), Number(score === 0), Number(score === 0.5),
    );
  }
}
