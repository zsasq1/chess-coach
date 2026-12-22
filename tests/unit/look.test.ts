import { describe, expect, it } from "vitest";
import { parseRepo, readTree } from "@/lib/look";

const pieces = (set: string) => ["w", "b"].flatMap((color) => [..."pnbrqk"].map((type) => `pieces/${set}/${color}${type}.png`));

describe("ссылка на репозиторий", () => {
  it.each([
    ["https://github.com/someone/chess.boards-and-pieces.git", "someone/chess.boards-and-pieces"],
    [" github.com/a/b/ ", "a/b"],
    ["https://github.com/a/b/tree/main/boards", "a/b"],
    ["https://github.com/a/b?tab=readme", "a/b"],
  ])("%s", (link, repo) => expect(parseRepo(link)).toBe(repo));

  it.each(["", "https://github.com/a", "https://example.com/a/b", "https://github.com.evil.com/a/b", "javascript:alert(1)"])(
    "не подходит: %s",
    (link) => expect(parseRepo(link)).toBeNull(),
  );
});

describe("состав репозитория", () => {
  it("находит доски и полные наборы", () => {
    const paths = ["README.md", "boards/stone.png", "boards/list.txt", ...pieces("gothic"), ...pieces("broken").slice(1)];
    expect(readTree(paths)).toEqual({ boards: ["stone.png"], sets: ["gothic"] });
  });
  it("чужой репозиторий пуст", () => expect(readTree(["src/index.ts"])).toEqual({ boards: [], sets: [] }));
});
