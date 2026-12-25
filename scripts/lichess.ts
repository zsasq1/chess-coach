import { zstdDecompressSync } from "node:zlib";

const PUZZLES = "https://database.lichess.org/lichess_db_puzzle.csv.zst";
const GAMES = "https://lichess.org/api/games/export/_ids?clocks=false&evals=false&opening=false";
/** Сервер отдаёт до 300 партий за раз. */
export const MAX_GAMES = 300;

// Загрузчик движка в Node.js убирает глобальный fetch, поэтому запоминаем его заранее.
const request = globalThis.fetch;

export type PuzzleRow = { id: string; fen: string; moves: string[]; rating: number; deviation: number; popularity: number; plays: number; tags: string[]; gameId: string };

async function range(from: number, length: number): Promise<Buffer> {
  const response = await request(PUZZLES, { headers: { Range: `bytes=${from}-${from + length - 1}` } });
  if (response.status !== 206) throw new Error(`Не удалось открыть базу: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Задачи из открытой базы Lichess (CC0): https://database.lichess.org/#puzzles
 * Скачиваются только первые блоки файла, около 9 МБ каждый. На диск они не пишутся.
 * Архив состоит из независимых блоков. Перед каждым стоит служебный кадр
 * на 12 байт (метка 0x184D2A50), в котором записан размер блока.
 */
export async function* readPuzzles(blocks: number): AsyncGenerator<PuzzleRow> {
  let position = 0;
  let rest = "";
  for (let block = 0; block < blocks; block++) {
    const header = await range(position, 12);
    if (header.readUInt32LE(0) !== 0x184d2a50) throw new Error("Формат архива изменился");
    const size = header.readUInt32LE(8);
    const lines = (rest + zstdDecompressSync(await range(position + 12, size)).toString("utf8")).split("\n");
    rest = lines.pop() ?? "";
    console.log(`Блок ${block + 1}: ${lines.length} строк`);
    for (const line of lines) {
      const [id, fen, moves, rating, deviation, popularity, plays, tags, game] = line.split(",");
      // Первая строка файла — названия столбцов.
      if (id === "PuzzleId") continue;
      yield {
        id, fen, moves: moves.split(" "), rating: Number(rating), deviation: Number(deviation), popularity: Number(popularity), plays: Number(plays),
        tags: tags.split(" "), gameId: /org\/(?:game\/)?(\w{8})/.exec(game)?.[1] ?? "",
      };
    }
    position += 12 + size;
  }
}

/** rating — рейтинг сильнейшего из двух игроков. */
export type LichessGame = { rating: number; moves: string[] };

/** Партии по номерам. */
export async function loadGames(ids: string[]): Promise<Map<string, LichessGame>> {
  const response = await request(GAMES, { method: "POST", headers: { Accept: "application/x-ndjson" }, body: ids.join(",") });
  if (!response.ok) throw new Error(`Lichess не отдал партии: ${response.status}`);
  const games = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
  return new Map(games.map(({ id, players, moves }) => [id, { rating: Math.max(players.white.rating, players.black.rating), moves: moves.split(" ") }]));
}
