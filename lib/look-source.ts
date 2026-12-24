import type { Source } from "./look";

/**
 * Готовый список досок и фигур, чтобы никому не приходилось вводить ссылку.
 * Здесь только названия: сами картинки браузер игрока берёт с GitHub, когда их выберут.
 * ref — версия репозитория: если автор что-то переименует, список не сломается.
 */
export const READY_SOURCE: Source = {
  repo: "GiorgioMegrelli/chess.com-boards-and-pieces",
  ref: "51131f1e8eb89d62f7d23ecc023f39a36e39dd24",
  boards: [
    "4fs27.png", "6m5lc.png", "8_bit.png", "9rdwe.png", "bases.png", "bju81.png", "blue.png", "brown.png", "bubblegum.png",
    "burled_wood.png", "checkers.png", "dark_wood.png", "dash.png", "g715q.png", "glass.png", "graffiti.png", "icy_sea.png", "light.png",
    "lolz.png", "marble.png", "metal.png", "my2xa.png", "neon.png", "newspaper.png", "ohdxn.png", "orange.png", "parchment.png",
    "purple.png", "red.png", "sand.png", "sky.png", "stone.png", "tan.png", "tournament.png", "translucent.png", "walnut.png", "z4m3d.png",
  ],
  sets: [
    "3d_chesskid", "3d_plastic", "3d_staunton", "3d_wood", "8_bit", "8qetl", "alpha", "bases", "book", "bubblegum", "ca09k", "cases",
    "classic", "club", "condal", "dash", "ejgfv", "game_room", "glass", "gothic", "graffiti", "icy_sea", "light", "lolz", "luca", "marble",
    "maya", "metal", "modern", "nature", "neo_wood", "neon", "newspaper", "ocean", "sky", "space", "tigers", "tournament", "vintage",
    "wood",
  ],
};
