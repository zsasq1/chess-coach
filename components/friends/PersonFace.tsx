import { pieceImage } from "../PieceImage";

/** Те же краски, что за портретами ботов, только светлее: пешка на них видна и в маленьком квадрате. */
const TILES = ["#4d8a86, #234f4d", "#8a6690, #4b3053", "#a8644f, #5f2f25", "#587fa8, #2b4563", "#a98440, #5e461b", "#75894f, #3c4a26", "#7a6fb0, #3d3468", "#a65c74, #5a2a3b"];

/** Цвет плитки у человека всегда один и тот же: он зависит только от id. */
function tile(id: string): string {
  let sum = 0;
  for (const char of id) sum = (sum * 31 + char.charCodeAt(0)) >>> 0;
  return TILES[sum % TILES.length];
}

/** Портрет игрока: пешка на цветной плитке. Фигура та же, что на доске. */
export function PersonFace({ person, className = "" }: { person: { id: string; name: string }; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="person-face"
      className={`block aspect-square rounded-lg bg-no-repeat ${className}`}
      style={{ backgroundImage: `${pieceImage("wP")}, radial-gradient(110% 110% at 30% 20%, ${tile(person.id)})`, backgroundSize: "88%, cover", backgroundPosition: "50% 40%, 0 0" }}
    />
  );
}
