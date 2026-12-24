/**
 * Рисует доску и фигуры и сохраняет готовые картинки в public/board.
 * Мрамор и металл считаются SVG-фильтрами: на телефоне это медленно, поэтому запекаем заранее.
 * Запуск: npx tsx scripts/build-board.mts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const OUT = "public/board";
const PIECE_SIZE = 192;
const BOARD_SIZE = 1200;

/** outline: силуэт с заливкой, detail: линии поверх, dark: залитые мелочи. */
type Shape = { outline: string[]; detail?: string[]; dark?: string[] };

const SHAPES: Record<string, Shape> = {
  P: {
    outline: [
      "M26 90V83Q26 78 32 76C41 71 45 62 45.500 47H54.500C55 62 59 71 68 76Q74 78 74 83V90z",
      "M34 48C37 41 43 38 50 38C57 38 63 41 66 48Q50 53 34 48z",
      "M50 14A12.500 12.500 0 1 1 50 39A12.500 12.500 0 1 1 50 14z",
    ],
    detail: ["M31 82H69"],
  },
  R: {
    outline: [
      "M32 78L34.500 41H65.500L68 78z",
      "M23 14H35V21H44V14H56V21H65V14H77V31L70 41H30L23 31z",
      "M27 76H73V82H79V91H21V82H27z",
    ],
    detail: ["M27 32H73", "M34 51H66M33.500 60H66.500M33 69H67", "M45 42V51M57 42V51M40 51V60M51 51V60M61 51V60M46 60V69M57 60V69M40 69V76M51 69V76M62 69V76", "M28 83H72"],
  },
  N: {
    outline: [
      "M33 91C33 77 41 72 47 64C50 60 51 57 51 54C46 58 40 59 36 61C33 66 29 70 23 69L22 64L18 65C13 62 12 56 15 51L28 33C30 27 34 23 40 20L43 10L52 18C74 23 85 45 82 91z",
    ],
    detail: ["M51 54C53 51 54 48 54 45", "M57 25C70 34 76 52 74 84", "M22 64L30 57"],
    dark: ["M33 36Q39 31 44 34Q40 39 34 38.500z", "M18.500 55Q20 52 22.500 53Q21.500 56 18.500 55z"],
  },
  B: {
    outline: [
      "M50 77C45 86 34 84 27 84C20 84 17 87 16 91H45Q49 91 50 87Q51 91 55 91H84C83 87 80 84 73 84C66 84 55 86 50 77z",
      "M35 66H65L68 78H32z",
      "M50 19C35 27 26 39 28 51C29 58 33 62 36 67H64C67 62 71 58 72 51C74 39 65 27 50 19z",
      "M50 8A6 6 0 1 1 50 20A6 6 0 1 1 50 8z",
    ],
    detail: ["M50 33V53M41 41H59", "M34 72H66"],
  },
  Q: {
    outline: [
      "M27 75L14 38L32 55L31 24L45 51L50 19L55 51L69 24L68 55L86 38L73 75z",
      "M14 32A5 5 0 1 1 14 42A5 5 0 1 1 14 32zM31 18A5 5 0 1 1 31 28A5 5 0 1 1 31 18zM50 12A5.500 5.500 0 1 1 50 23A5.500 5.500 0 1 1 50 12zM69 18A5 5 0 1 1 69 28A5 5 0 1 1 69 18zM86 32A5 5 0 1 1 86 42A5 5 0 1 1 86 32z",
      "M26 72Q50 65 74 72L71 82L75 91Q50 86 25 91L29 82z",
    ],
    detail: ["M29 82Q50 76 71 82", "M50 69L56 73.500L50 78L44 73.500z"],
  },
  K: {
    outline: [
      "M46.500 6H53.500V12H60V19H53.500V28H46.500V19H40V12H46.500z",
      "M50 45C46 31 24 27 16 41C10 53 21 65 29 75H71C79 65 90 53 84 41C76 27 54 31 50 45z",
      "M50 68C42 56 39 41 50 27C61 41 58 56 50 68z",
      "M26 72Q50 65 74 72L71 82L75 91Q50 86 25 91L29 82z",
    ],
    detail: ["M29 82Q50 76 71 82", "M50 69L56 73.500L50 78L44 73.500z", "M50 38V52"],
  },
};

const METAL = {
  w: { light: "#eef3f6", mid: "#c9d2d9", deep: "#8f9ba6", line: "#15181b", shine: "#ffffff", grain: 0.16 },
  b: { light: "#c79c5c", mid: "#9a7138", deep: "#5d4019", line: "#1a1108", shine: "#ffe2ae", grain: 0.34 },
};

function pieceSvg(color: "w" | "b", type: string): string {
  const metal = METAL[color];
  const { outline, detail = [], dark = [] } = SHAPES[type];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${PIECE_SIZE}" height="${PIECE_SIZE}">
  <defs>
    <linearGradient id="m" x1="0" y1="0" x2="1" y2=".9">
      <stop offset="0" stop-color="${metal.light}"/><stop offset=".5" stop-color="${metal.mid}"/><stop offset="1" stop-color="${metal.deep}"/>
    </linearGradient>
    <filter id="f" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" seed="${type.charCodeAt(0)}" result="n"/>
      <feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.600 0 0 0 -.55" result="grain"/>
      <feComponentTransfer in="grain" result="soft"><feFuncA type="linear" slope="${metal.grain * 2.4}"/></feComponentTransfer>
      <feComposite in="soft" in2="SourceAlpha" operator="in" result="speck"/>
      <feGaussianBlur in="SourceAlpha" stdDeviation="2.200" result="b"/>
      <feSpecularLighting in="b" surfaceScale="3.500" specularConstant=".55" specularExponent="16" lighting-color="${metal.shine}" result="s">
        <feDistantLight azimuth="235" elevation="48"/>
      </feSpecularLighting>
      <feComposite in="s" in2="SourceAlpha" operator="in" result="shine"/>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="speck"/><feMergeNode in="shine"/></feMerge>
    </filter>
    <filter id="d" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.200" stdDeviation="1.100" flood-opacity=".5"/></filter>
  </defs>
  <g filter="url(#d)" stroke-linejoin="round" stroke-linecap="round">
    ${outline.map((d) => `<path d="${d}" fill="${metal.line}" stroke="${metal.line}" stroke-width="5.200"/>`).join("")}
    ${outline.map((d) => `<g><path d="${d}" fill="none" stroke="${metal.line}" stroke-width="5.200"/><path d="${d}" fill="url(#m)" filter="url(#f)"/></g>`).join("")}
    ${detail.map((d) => `<path d="${d}" fill="none" stroke="${metal.line}" stroke-width="2.200" opacity=".88"/>`).join("")}
    ${dark.map((d) => `<path d="${d}" fill="${metal.line}"/>`).join("")}
  </g></svg>`;
}

/** 64 разные плитки: светлый мрамор с прожилками и тёмный сланец. */
function boardSvg(): string {
  const cell = 100;
  const tiles: string[] = [];
  const filters: string[] = [];
  for (let row = 0; row < 8; row++) {
    for (let file = 0; file < 8; file++) {
      const dark = (row + file) % 2 === 1;
      const seed = row * 8 + file + 3;
      const id = `t${seed}`;
      const turn = (seed * 47) % 360;
      filters.push(
        dark
          ? `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency=".075 .1" numOctaves="4" seed="${seed}" result="n"/>
              <feDiffuseLighting in="n" surfaceScale="1.500" lighting-color="#656361" result="l"><feDistantLight azimuth="${225 + (seed % 5) * 6}" elevation="42"/></feDiffuseLighting>
            </filter>`
          : `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency=".016 .05" numOctaves="5" seed="${seed}" result="n"/>
              <feColorMatrix in="n" values=".34 0 0 0 .59  .34 0 0 0 .585  .34 0 0 0 .56  0 0 0 0 1" result="c"/>
              <feTurbulence type="turbulence" baseFrequency=".012 .04" numOctaves="4" seed="${seed + 90}" result="v"/>
              <feColorMatrix in="v" values="0 0 0 0 .42  0 0 0 0 .42  0 0 0 0 .4  -7 0 0 0 .62" result="veins"/>
              <feMerge><feMergeNode in="c"/><feMergeNode in="veins"/></feMerge>
            </filter>`,
      );
      const x = file * cell;
      const y = row * cell;
      // Плитка больше клетки и повёрнута, чтобы прожилки шли в разные стороны.
      tiles.push(`<svg x="${x}" y="${y}" width="${cell}" height="${cell}" viewBox="0 0 100 100" overflow="hidden">
        <g transform="rotate(${turn} 50 50)"><rect x="-25" y="-25" width="150" height="150" filter="url(#${id})"/></g>
        <path d="M0 100V0H100" fill="none" stroke="#fff" stroke-opacity="${dark ? 0.07 : 0.22}" stroke-width="1.600"/>
        <path d="M100 0V100H0" fill="none" stroke="#000" stroke-opacity="${dark ? 0.5 : 0.28}" stroke-width="1.600"/>
      </svg>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="${BOARD_SIZE}" height="${BOARD_SIZE}"><defs>${filters.join("")}</defs>${tiles.join("")}</svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: BOARD_SIZE, height: BOARD_SIZE } });
mkdirSync(OUT, { recursive: true });

async function bake(name: string, svg: string, size: number, quality: number): Promise<void> {
  await page.setContent(`<style>*{margin:0}svg{display:block}</style>${svg}`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  const webp = await page.evaluate(
    async ([data, side, q]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = side as number;
      canvas.getContext("2d")!.drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", q as number).split(",")[1];
    },
    [png.toString("base64"), size, quality] as const,
  );
  const file = Buffer.from(webp, "base64");
  writeFileSync(`${OUT}/${name}.webp`, file);
  console.log(`${name}.webp ${Math.round(file.length / 1024)} КБ`);
}

for (const color of ["w", "b"] as const) for (const type of Object.keys(SHAPES)) await bake(color + type, pieceSvg(color, type), PIECE_SIZE, 0.9);
await bake("board", boardSvg(), BOARD_SIZE, 0.72);
/** Значок сайта: серебряный конь на тёмном камне. */
async function icon(file: string, size: number): Promise<void> {
  const uri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  await page.setContent(`<style>*{margin:0}div{width:${size}px;height:${size}px;background:url(${uri(boardSvg())}) 0 0/800% 800%;background-position:14.2857% 0;display:grid;place-items:center}img{width:82%}</style>
    <div><img src="${uri(pieceSvg("w", "N"))}"></div>`);
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  await page.waitForTimeout(500);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: size, height: size } });
  // Большой значок сжимаем палитрой: 280 КБ превращаются в 88 КБ без видимой разницы.
  writeFileSync(
    file,
    size === 512 ? await sharp(png).png({ palette: true, quality: 94, dither: 0, effort: 10, compressionLevel: 9 }).toBuffer() : png,
  );
}
await icon("app/icon.png", 96);
await icon("app/apple-icon.png", 180);
await icon(`${OUT}/icon-512.png`, 512);
await browser.close();
