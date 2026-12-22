/**
 * Готовит анимации тренера: папка с GIF превращается в полосы кадров public/coach/*.webp.
 * Полоса весит в несколько раз меньше GIF, и сайт сам решает, когда играть и когда замереть.
 * Запуск: npx tsx scripts/build-coach.mts ~/Downloads/Viktor/gif
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { EMOTION_NAMES } from "../lib/coach/emotions";

const source = process.argv[2];
if (!source) throw new Error("Укажи папку с файлами вида 01_hello.gif");
const OUT = path.resolve("public/coach");
const files = readdirSync(source);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const times: Record<string, number[]> = {};
for (const name of EMOTION_NAMES) {
  const file = files.find((item) => item.replace(/^\d+_/, "") === `${name}.gif`);
  if (!file) throw new Error(`Нет анимации ${name}`);
  const gif = path.join(source, file);
  times[name] = (await sharp(gif, { pages: -1 }).metadata()).delay!;
  // Кадры GIF sharp отдаёт одной вертикальной полосой.
  const { data, info } = await sharp(gif, { pages: -1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, channels } = info;
  const height = data.length / width / channels;
  await sharp(data, { raw: { width, height, channels } }).webp({ quality: 76, effort: 6 }).toFile(path.join(OUT, `${name}.webp`));
}
// Спокойное лицо видно сразу, пока анимации загружаются.
await sharp(path.join(source, files.find((item) => item.endsWith("_wink.gif"))!)).removeAlpha().webp({ quality: 82, effort: 6 }).toFile(path.join(OUT, "calm.webp"));
const rows = Object.entries(times).map(([name, list]) => `  "${name}": [${list.join(", ")}]`);
writeFileSync("lib/coach/emotion-times.json", `{\n${rows.join(",\n")}\n}\n`);
