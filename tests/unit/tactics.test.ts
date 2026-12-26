import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { exchangeGain, gamePhase, hangingPieces, lineSwing, moveMotifs, withTurn } from "@/lib/chess/tactics";

describe("размен на поле", () => {
  it("незащищённая фигура теряется целиком", () => {
    expect(exchangeGain("4k3/8/8/4n3/8/8/4R3/4K3 w - - 0 1", "e5", "w")).toBe(3);
  });
  it("защищённую пешкой фигуру ладьёй бить невыгодно", () => {
    expect(exchangeGain("4k3/8/3p4/4n3/8/8/4R3/4K3 w - - 0 1", "e5", "w")).toBe(0);
  });
  it("учитывает сдвоенные ладьи", () => {
    expect(exchangeGain("4k3/8/3p4/4r3/8/8/4R3/3KR3 w - - 0 1", "e5", "w")).toBe(1);
  });
  it("король не берёт защищённую фигуру", () => {
    expect(exchangeGain("4k3/8/8/8/8/2b5/3n4/3K4 w - - 0 1", "d2", "w")).toBe(0);
  });
});

describe("висящие фигуры", () => {
  it("находит слона без защиты", () => {
    const found = hangingPieces("4k3/8/8/8/2b5/8/8/2R1K3 w - - 0 1", "b");
    expect(found.map((p) => p.square)).toEqual(["c4"]);
    expect(found[0].undefended).toBe(true);
  });
  it("в начальной позиции ничего не висит", () => {
    expect(hangingPieces(new Chess().fen(), "w")).toEqual([]);
  });
  it("связанная фигура не считается нападающей", () => {
    // Чёрный конь e7 связан ладьёй e1 и не может взять слона d5.
    expect(hangingPieces("4k3/4n3/8/3B4/8/8/8/4RK2 b - - 0 1", "w")).toEqual([]);
  });
  it("под шахом соперник не заберёт фигуру, если это не спасает короля", () => {
    expect(hangingPieces("4k3/8/8/r2B4/8/8/8/4RK2 b - - 0 1", "w")).toEqual([]);
    expect(hangingPieces("4k3/8/8/r2B4/8/8/8/3R1K2 b - - 0 1", "w")).toEqual([]);
    expect(hangingPieces("4k3/8/8/r2B4/8/8/8/5K2 b - - 0 1", "w").map((p) => p.square)).toEqual(["d5"]);
  });
});

describe("мотивы хода", () => {
  it("вилка конём на короля и ладью", () => {
    const motifs = moveMotifs("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")!;
    expect(motifs.check).toBe(true);
    expect(motifs.fork.map((p) => p.square).sort()).toEqual(["a8", "e8"]);
  });
  it("вилка не засчитывается, если фигуру сразу съедят", () => {
    const motifs = moveMotifs("r2qk3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")!;
    expect(motifs.fork).toEqual([]);
  });
  it("связка коня с королём", () => {
    const motifs = moveMotifs("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "f1b5")!;
    expect(motifs.pin?.front.square).toBe("c6");
    expect(motifs.pin?.behind.type).toBe("k");
  });
  it("сквозной удар по королю и ладье", () => {
    const motifs = moveMotifs("4r3/8/8/4k3/8/8/8/K6R w - - 0 1", "h1e1")!;
    expect(motifs.skewer?.behind.square).toBe("e8");
  });
  it("мат на последней горизонтали", () => {
    expect(moveMotifs("6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 1", "e1e8")?.mate).toBe(true);
  });
  it("вскрытое нападение", () => {
    const motifs = moveMotifs("4q1k1/8/8/8/4N3/8/8/K3R3 w - - 0 1", "e4c3")!;
    expect(motifs.discovered.map((p) => p.square)).toContain("e8");
  });
  it("спасает фигуру, на которую напали", () => {
    const motifs = moveMotifs("4k3/8/8/2b5/8/4N3/8/4K3 w - - 0 1", "e1e2")!;
    expect(motifs.rescues?.square).toBe("e3");
  });
  it("защитник, которого заберут даром, никого не спас", () => {
    // Пешка d6 закрыла ладью b8 от слона, но слон берёт её с шахом и нападает снова.
    expect(moveMotifs("1rb2k1r/pp1p3p/4p3/8/3P1B1P/6N1/PPP1PPPR/2RQKBN1 b - - 0 16", "d7d6")!.rescues).toBeNull();
    // Та же пешка под защитой коня: теперь ладья и правда спасена.
    expect(moveMotifs("1rb2k1r/pp1p1n1p/4p3/8/3P1B1P/6N1/PPP1PPPR/2RQKBN1 b - - 0 16", "d7d6")!.rescues?.square).toBe("b8");
  });
  it("рокировка и развитие", () => {
    expect(moveMotifs("4k3/8/8/8/8/8/8/4K2R w K - 0 1", "e1g1")?.castles).toBe(true);
    expect(moveMotifs(new Chess().fen(), "g1f3")?.develops).toBe(true);
  });
  it("невозможный ход отклоняется", () => {
    expect(moveMotifs(new Chess().fen(), "e2e5")).toBeNull();
  });
});

describe("итог варианта", () => {
  it("равный размен даёт ноль", () => {
    const fen = "4k3/3p4/2n5/8/8/8/8/2R1K3 w - - 0 1";
    expect(lineSwing(fen, ["c1c6", "d7c6"], "w")).toBe(-2);
  });
  it("выигрыш фигуры", () => {
    expect(lineSwing("4k3/8/8/4n3/8/8/4R3/4K3 w - - 0 1", ["e2e5", "e8d7"], "w")).toBe(3);
  });
});

describe("вспомогательное", () => {
  it("нельзя передать ход, если король останется под шахом", () => {
    expect(withTurn("4k3/8/8/8/8/8/4R3/4K3 b - - 0 1", "w")).toBeNull();
  });
  it("определяет стадию партии", () => {
    expect(gamePhase(new Chess())).toBe("opening");
    expect(gamePhase(new Chess("4k3/pppp4/8/8/8/8/PPPP4/R3K3 w - - 0 30"))).toBe("endgame");
  });
});
