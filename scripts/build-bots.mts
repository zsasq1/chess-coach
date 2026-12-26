/**
 * Рисует портреты ботов и сохраняет готовые картинки в public/bots.
 * Все лица собраны из одних деталей и освещены, как портрет тренера: тёплый свет слева, тень справа.
 * Запуск: npx tsx scripts/build-bots.mts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const OUT = "public/bots";
const SIZE = 544;
/** Для списка: портрет там не шире 137 точек, а маленькая картинка рисуется быстрее. */
const SMALL = 320;
let uid = 0;
const INK = "#1c1210";
const RIM = "#f0a552";

/** Залитая форма: слева тёплый свет, справа тень, вокруг тонкая линия. */
function lit(
  d: string, [base, shade]: readonly string[],
  { dx = 9, dy = 3, rim = 4, lw = 3, inside = "", glow = 0.85 }: { dx?: number; dy?: number; rim?: number; lw?: number; inside?: string; glow?: number } = {},
): string {
  const c = `c${uid++}`;
  return `<clipPath id="${c}"><path d="${d}"/></clipPath><mask id="m${c}"><path d="${d}" fill="#fff"/><path d="${d}" transform="translate(${rim} ${rim * 0.45})" fill="#000"/></mask>
  <g clip-path="url(#${c})"><path d="${d}" fill="${shade}"/><path d="${d}" transform="translate(${-dx} ${-dy})" fill="${base}"/>${inside}
  ${rim ? `<rect width="320" height="320" fill="${RIM}" opacity="${glow}" mask="url(#m${c})"/>` : ""}</g>
  <path d="${d}" fill="none" stroke="${INK}" stroke-width="${lw}" stroke-linejoin="round"/>`;
}
const fill = (d: string, color: string, opacity = 1) => `<path d="${d}" fill="${color}" opacity="${opacity}"/>`;
const line = (d: string, color = INK, w = 3, opacity = 1) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;

/** look — куда смотрит, lid — насколько опущено веко, lash — ресницы, bag — складка под глазом. */
type Eye = { w: number; h: number; iris: string; skin: string; look?: [number, number]; lash?: number; side?: number; lid?: number; bag?: number };
function eye(x: number, y: number, { w, h, iris, skin, look = [0, 0], lash = 0, side = 1, lid = 0, bag = 0.8 }: Eye): string {
  const c = `e${uid++}`;
  const top = h * 1.5 * (1 - lid), white = `M${x - w} ${y + 1.5}Q${x - side} ${y - top} ${x + w} ${y}Q${x} ${y + h * 1.25} ${x - w} ${y + 1.5}Z`;
  const [lx, ly] = look, R = h * 0.92;
  return `<clipPath id="${c}"><path d="${white}"/></clipPath><path d="${white}" fill="#f7efe4"/>
  <g clip-path="url(#${c})"><circle cx="${x + lx}" cy="${y - 0.8 + ly}" r="${R}" fill="${iris}"/><circle cx="${x + lx}" cy="${y - 0.8 + ly}" r="${R * 0.52}" fill="#120b0a"/>
  <path d="M${x - w} ${y - top}H${x + w}V${y - top * 0.42}Q${x} ${y - top * 0.72} ${x - w} ${y}Z" fill="#3a1f18" opacity=".32"/><circle cx="${x + lx - R * 0.36}" cy="${y - 1.2 + ly - R * 0.36}" r="${R * 0.27}" fill="#fff"/></g>
  <path d="M${x - w - 1} ${y + 2}Q${x - side} ${y - top - 1.5} ${x + w + 1} ${y + 0.5}" fill="none" stroke="${INK}" stroke-width="${3 + lash * 0.5}" stroke-linecap="round"/>
  ${lash ? `<path d="M${x + side * (w - 1)} ${y - 1}l${side * 5} ${-4 * lash}M${x + side * (w - 4)} ${y - 3.5}l${side * 4} ${-5 * lash}" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>` : ""}
  <path d="M${x - w * 0.75} ${y - top * 0.72 - 3}Q${x} ${y - top - 4.5} ${x + w * 0.85} ${y - top * 0.6 - 2.5}" fill="none" stroke="${skin}" stroke-width="2" stroke-linecap="round"/>
  <path d="M${x - w * 0.6} ${y + h * 0.95}Q${x} ${y + h * 1.35} ${x + w * 0.65} ${y + h * 0.8}" fill="none" stroke="${skin}" stroke-width="1.8" stroke-linecap="round" opacity="${bag}"/>`;
}
/** Бровь: толще к переносице. side: -1 левая, 1 правая. */
function brow(x: number, y: number, side: number, { w, h, tilt = 0, arch = 5, color }: { w: number; h: number; tilt?: number; arch?: number; color: string }): string {
  const inX = x - side * w, outX = x + side * w, inY = y + tilt, outY = y - tilt + 1;
  return `<path d="M${inX} ${inY + h / 2}Q${inX - side} ${inY - h / 2} ${inX + side * 3} ${inY - h / 2}Q${x + side * 2} ${y - arch - h / 2} ${outX} ${outY}Q${x + side} ${y - arch + h / 2 + 1} ${inX} ${inY + h / 2}Z" fill="${color}"/>`;
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="${SIZE}" height="${SIZE}">`;
/** Фон прозрачный: ровный переход цвета webp портит, поэтому его рисует components/bots/BotFace.tsx. */
const svg = (body: string): string => `${SVG}<defs>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="metal" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency=".17" numOctaves="3" seed="7"/>
    <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .9 0 0 0 -.38"/>
    <feComposite in2="SourceAlpha" operator="in" result="grain"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="grain"/></feMerge>
    <feDropShadow dx="0" dy="4" stdDeviation="3.5" flood-opacity=".5"/>
  </filter>
  </defs>${body}</svg>`;

const SKIN = {
  fair: ["#efbd97", "#c98663", "#97503a"], rosy: ["#e9ab88", "#bf7657", "#8b4331"], tan: ["#cb8c60", "#98603f", "#65371f"], pale: ["#f1c8a8", "#cc9072", "#9d5942"], olive: ["#dba577", "#ab7148", "#774428"],
};

const STEEL = ["#c9ced0", "#7d878c"], BRASS = ["#e0b14d", "#8f6a22"];

type Skin = readonly string[];
/** Голова рисуется вокруг точки (160, 150), подбородок на 222. Здесь её увеличиваем и наклоняем. */
const head = (body: string, { tilt, scale, y }: { tilt: number; scale: number; y: number }) => `<g transform="translate(160 ${y}) rotate(${tilt}) scale(${scale}) translate(-160 -222)">${body}</g>`;
const neck = (s: Skin, w: number, top: number, bottom: number) => lit(`M${160 - w} ${top}L${160 - w - 3} ${bottom}Q160 ${bottom + 26} ${160 + w + 3} ${bottom}L${160 + w} ${top}Z`, [s[1], s[1]], { rim: 4, inside: fill(`M100 ${top}H220V240Q160 268 100 240Z`, s[2], 0.55) });
const ear = (x: number, y: number, side: number, s: Skin) => lit(`M${x} ${y - 13}C${x + side * 12} ${y - 20} ${x + side * 17} ${y - 5} ${x + side * 12} ${y + 7}C${x + side * 9} ${y + 16} ${x + side * 3} ${y + 17} ${x - side * 2} ${y + 14}Z`, side < 0 ? [s[0], s[1]] : [s[1], s[1]], { rim: side < 0 ? 3 : 0 }) + line(`M${x + side * 4} ${y - 8}Q${x + side * 10} ${y - 6} ${x + side * 6} ${y + 5}`, s[2], 2);
/** Правая сторона лица в тени. */
const plane = (s: Skin) => fill("M200 84C206 116 196 132 193 148C199 168 188 194 166 210C156 217 148 224 146 240L232 240V84Z", s[1], 0.7);
const nose = (s: Skin, x: number, y: number, w: number) => fill(`M${x + 2} ${y - 32}C${x + 7} ${y - 22} ${x + w + 2} ${y - 10} ${x + w + 1} ${y - 1}Q${x + 6} ${y + 5} ${x} ${y + 4}Q${x + 4} ${y - 14} ${x + 2} ${y - 32}Z`, s[1], 0.8) + line(`M${x - w} ${y - 4}Q${x - w - 1} ${y + 2} ${x - 5} ${y + 2}Q${x} ${y + 6} ${x + 5} ${y + 2}Q${x + w + 2} ${y + 2} ${x + w} ${y - 5}`, s[2], 2.6);
const cheeks = (y: number, l: number, r: number, o: number) => `<g filter="url(#soft)" fill="#dc5535" opacity="${o * 1.5}"><ellipse cx="${l}" cy="${y}" rx="13" ry="8"/><ellipse cx="${r}" cy="${y}" rx="11" ry="8"/></g>`;
const eyes = (l: number, r: number, y: number, o: Eye) => eye(l, y, { ...o, side: -1 }) + eye(r, y, o);

const MAN = "M107 136C104 96 124 72 160 72C196 72 216 96 213 136C213 162 210 180 200 198C190 214 175 224 160 224C145 224 130 214 120 198C110 180 107 162 107 136Z";
const LADY = "M110 136C107 96 126 74 160 74C194 74 213 96 210 136C210 160 205 177 194 194C184 209 171 220 160 220C149 220 136 209 126 194C115 177 110 160 110 136Z";

const SCREEN =
  lit("M100 98H220C236 98 244 108 244 122V166C244 182 236 190 220 190H100C84 190 76 182 76 166V122C76 108 84 98 100 98Z", ["#14262a", "#0b1518"], { rim: 0, lw: 4, inside: fill("M84 104H150L104 186H84Z", "#fff", 0.07) }) +
  `<g filter="url(#glow)" fill="#8fdc6a"><rect x="102" y="122" width="34" height="42" rx="13"/><rect x="184" y="122" width="34" height="42" rx="13"/></g><g fill="#e9ffd9"><rect x="109" y="129" width="11" height="14" rx="5.5"/><rect x="191" y="129" width="11" height="14" rx="5.5"/></g>` + line("M146 172Q160 181 174 172", "#8fdc6a", 5);
/** Голова робота без экрана с глазами. */
const robot = (metal: readonly string[], trim: readonly string[]) =>
  line("M160 62V34", INK, 11) + line("M160 62V34", metal[0], 5) + lit("M148 24A12 12 0 1 1 172 24A12 12 0 1 1 148 24Z", trim, { rim: 3 }) +
  lit("M44 128H66V186H44Q34 186 34 174V140Q34 128 44 128Z", trim) + lit("M276 128H254V186H276Q286 186 286 174V140Q286 128 276 128Z", [trim[1], trim[1]], { rim: 0 }) +
  lit("M96 58H224C250 58 264 76 264 100V198C264 226 246 244 220 244H100C74 244 56 226 56 198V100C56 76 70 58 96 58Z", metal, { rim: 7, dx: 16, inside: line("M56 210H264", INK, 3, 0.45) + fill("M74 78a5 5 0 1 0 .1 0ZM246 78a5 5 0 1 0 .1 0Z", INK, 0.45) + line("M100 70H176", "#fff", 6, 0.6) }) +
  line("M124 226H196", INK, 9, 0.7) + line("M138 222V230M152 222V230M168 222V230M182 222V230", metal[0], 3);

const BOTS: Record<string, () => string> = {
  tyoma() {
    const s = SKIN.fair, h = ["#d98f3c", "#96551f"];
    return svg(
      lit("M36 330C38 292 78 276 126 266L194 266C242 276 282 292 284 330Z", ["#e8dcc6", "#ab9a86"], { rim: 5, dx: 16, inside: fill("M30 290H290V304H30ZM30 314H290V330H30Z", "#bf4b3f") + fill("M200 250H300V330H214Z", "#4a1a14", 0.28) }) + neck(s, 32, 215, 270) +
      line("M114 270Q160 306 206 270", INK, 3) +
      head(
        ear(106, 160, -1, s) + ear(214, 160, 1, s) +
        lit("M104 142C102 100 124 78 160 78C196 78 218 100 216 142C217 170 212 188 200 202C189 215 174 222 160 222C146 222 131 215 120 202C108 188 103 170 104 142Z", s, { dx: 5, inside: plane(s) + cheeks(183, 126, 195, 0.45) }) +
        eyes(135, 185, 156, { w: 15, h: 12, bag: 0.3, iris: "#3f6f7d", skin: s[2], look: [-1, 0] }) +
        brow(133, 132, -1, { w: 14, h: 6, tilt: -2, arch: 6, color: "#8d4f1e" }) + brow(187, 130, 1, { w: 14, h: 6, tilt: 0, arch: 8, color: "#8d4f1e" }) +
        line("M151 177Q158 183 166 177", s[2], 2.8) +
        `<g fill="#b1622f" opacity=".75">${[[126, 175], [134, 179], [128, 184], [186, 176], [194, 179], [188, 184], [147, 173], [170, 173]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.9"/>`).join("")}</g>` +
        fill("M136 190Q160 198 184 189Q181 211 160 212Q139 211 136 190Z", "#6b211d") + fill("M139 191Q160 198 181 190L179 197Q160 203 141 198Z", "#fff6ea") + line("M160 195V202", "#8a5a48", 2.6) + fill("M147 208Q160 200 173 208Q160 214 147 208Z", "#d5655a") + line("M133 188Q136 191 136 190Q160 198 184 189L187 187", INK, 3) +
        lit("M100 148C92 120 96 94 108 82L98 78C108 68 120 66 128 66L122 54C138 52 150 56 156 62C160 52 172 46 184 48L180 58C196 56 210 66 216 78L208 80C224 96 226 122 220 148C214 136 210 128 206 118L198 126L188 108L176 122L162 106L148 122L138 108L126 126L116 116C110 128 106 138 100 148Z", h, { rim: 6, dx: 10, inside: line("M128 66C120 78 116 92 116 116M156 62C144 74 138 90 138 108M162 106C160 90 166 72 180 58M188 108C190 92 200 82 208 80M108 82C104 94 104 108 106 122", "#8a4a19", 2.8) + line("M140 66C130 76 126 88 126 102M176 66C168 76 168 86 170 98", "#f4bf6b", 3) }),
        { tilt: 5, scale: 1.38, y: 256 }));
  },
  lida() {
    const s = SKIN.pale, h = ["#dcd6cf", "#99918e"];
    return svg(
      lit("M10 326C14 286 58 268 118 254L202 254C262 268 306 286 310 326Z", ["#9a4149", "#5d2430"], { rim: 5, dx: 16 }) + neck(s, 36, 205, 268) +
      lit("M114 246C86 254 62 272 58 300L112 332H208L262 300C258 272 234 254 206 246C198 270 182 282 160 282C138 282 122 270 114 246Z", ["#eadfcb", "#b39e8a"], { rim: 5, inside: line("M92 256C102 286 128 306 160 306C192 306 218 286 228 256M72 272C86 306 120 326 160 326C200 326 234 306 248 272", "#ab937f", 2.8) }) +
      head(
        lit("M128 58C118 30 138 14 162 15C190 16 204 36 194 60Z", h, { rim: 6, inside: line("M136 50C140 32 156 24 172 27M148 56C152 42 164 36 180 40", "#8b827f", 2.6) }) +
        ear(108, 158, -1, s) + ear(212, 158, 1, s) + fill("M103 176a4 4 0 1 0 .1 0ZM216 176a4 4 0 1 0 .1 0Z", "#f0c25a") +
        lit("M106 144C104 100 126 78 160 78C194 78 216 100 214 144C216 166 213 184 201 199C190 212 174 219 160 219C146 219 130 212 119 199C107 184 104 166 106 144Z", s, { dx: 5, inside: plane(s) + cheeks(185, 126, 196, 0.5) }) +
        eyes(136, 184, 157, { w: 13, h: 8, iris: "#4f7a86", skin: s[2], lid: 0.05 }) +
        brow(134, 131, -1, { h: 6, w: 15, tilt: -2, arch: 6, color: "#a79d98" }) + brow(186, 131, 1, { h: 6, w: 15, tilt: -2, arch: 6, color: "#a79d98" }) + nose(s, 158, 181, 11) +
        fill("M136 193Q160 203 184 192Q178 209 160 209Q143 209 136 193Z", "#7c2f2a") + fill("M140 195Q160 203 180 194Q176 201 160 202Q145 202 140 195Z", "#fff6ea") + line("M131 190Q134 193 136 193Q160 203 184 192L189 188", INK, 2.8) +
        line("M114 166L121 169M114 173L120 175M207 166L200 169M207 173L201 175", s[2], 2, 0.7) +
        `<g fill="#fff" fill-opacity=".12" stroke="#d29a3f" stroke-width="4"><circle cx="135" cy="158" r="23"/><circle cx="185" cy="158" r="23"/></g>` + line("M157 155Q160 151 163 155M112 154L107 150M208 154L213 150", "#d29a3f", 3.6) + line("M120 150Q124 142 131 140M170 150Q174 142 181 140", "#fff", 3, 0.75) +
        lit("M100 160C88 106 112 56 162 56C212 56 232 106 220 160C217 132 208 114 188 103C174 95 164 88 160 80C154 92 142 99 130 107C114 117 104 134 100 160Z", h, { rim: 6, dx: 8, inside: line("M160 60C136 66 112 88 106 130M160 60C144 76 124 90 116 114M162 60C188 66 210 90 214 130M163 62C178 80 198 90 208 116", "#8b827f", 2.6) + line("M146 66C130 76 118 90 112 106M176 68C186 78 198 86 206 100", "#f7f3ee", 2.6) }),
        { tilt: -5, scale: 1.27, y: 255 }));
  },
  gosha() {
    const s = SKIN.rosy, h = ["#4a2a1c", "#2b1610"], W = ["#f3ede2", "#b7ab9f"];
    return svg(
      lit("M-8 326C0 280 54 266 112 254L208 254C266 266 320 280 328 326Z", W, { rim: 5, dx: 18, inside: fill("M108 296a6 6 0 1 0 .1 0ZM204 296a6 6 0 1 0 .1 0Z", "#8c7d72") }) + neck(s, 52, 205, 262) +
      lit("M104 246Q160 296 216 246L222 266Q196 292 172 294L186 326H134L148 294Q122 292 98 266Z", ["#c8463a", "#8a2a25"], { rim: 4, inside: line("M148 294Q160 300 172 294M150 298L146 324M168 298L174 324", "#6d1d1b", 2.6) }) +
      head(
        ear(98, 158, -1, s) + ear(222, 158, 1, s) +
        lit("M97 146C94 102 120 80 160 80C200 80 226 102 223 146C228 170 224 190 210 205C196 219 178 224 160 224C142 224 124 219 110 205C96 190 92 170 97 146Z", s, { dx: 5, inside: fill("M208 84C214 116 206 134 204 150C210 172 200 196 176 212C166 218 158 226 156 240L240 240V84Z", s[1], 0.65) + cheeks(180, 118, 203, 0.4) + fill("M96 78H224V116Q160 104 96 116Z", s[1], 0.7) }) +
        line("M134 214Q160 224 188 213", s[2], 2.4, 0.55) +
        eyes(134, 186, 151, { w: 14, h: 9.5, iris: "#4d3420", skin: s[2], look: [2, 1] }) +
        brow(132, 129, -1, { h: 9, w: 17, tilt: -3, arch: 7, color: h[0] }) + brow(188, 129, 1, { h: 9, w: 17, tilt: -3, arch: 7, color: h[0] }) + nose(s, 160, 178, 15) +
        fill("M138 193Q160 203 184 192Q181 214 161 214Q141 214 138 193Z", "#6b211d") + fill("M150 209Q161 200 173 208Q162 216 150 209Z", "#d5655a") + fill("M143 196Q160 203 180 195L178 200Q160 206 146 201Z", "#fff6ea") +
        lit("M160 184C150 181 138 184 130 191C124 196 116 196 113 189C108 202 120 209 132 206C144 204 154 199 160 192C166 199 176 204 188 206C200 209 212 202 207 189C204 196 196 196 190 191C182 184 170 181 160 184Z", h, { rim: 2.5, glow: 0.7 }) +
        fill("M99 112C96 130 98 146 101 154L109 144C107 132 108 122 112 112Z", h[0]) + fill("M221 112C224 130 222 146 219 154L211 144C213 132 212 122 208 112Z", h[1]) +
        // колпак
        lit("M106 110C84 104 74 82 84 64C92 48 110 46 120 52C126 34 146 26 164 28C184 28 200 38 204 52C218 46 236 54 240 70C244 88 232 104 214 110Z", W, { rim: 6, dx: 12, inside: line("M120 52C126 60 126 72 120 82M204 52C196 60 194 72 200 84M164 60C162 70 164 82 166 88", "#a3968c", 3) }) +
        lit("M103 98Q160 82 217 98L215 124Q160 108 105 124Z", ["#e7dfd2", "#a89b90"], { rim: 4, inside: line("M126 94L127 118M150 90L150 114M174 90L173 114M197 94L195 118", "#a3968c", 2.4) }),
        { tilt: 4, scale: 1.22, y: 246 }));
  },
  sonya() {
    const s = SKIN.fair, h = ["#5f3626", "#351b14"];
    return svg(
      lit("M10 326C14 284 60 268 116 254L204 254C260 268 306 284 310 326Z", ["#d99a3a", "#955e1f"], { rim: 5, dx: 16 }) + neck(s, 32, 205, 266) +
      lit("M112 244C86 250 74 266 80 284C116 312 204 312 240 284C246 266 234 250 208 244C206 268 184 280 160 280C136 280 114 268 112 244Z", ["#eab252", "#a56b26"], { rim: 5 }) + line("M136 292L133 326M186 292L190 324", "#f7e8cb", 5) +
      head(
        lit("M120 66C100 50 108 20 138 22C148 6 186 8 188 28C214 28 218 56 198 68Z", h, { rim: 6, inside: line("M128 56C126 40 138 32 152 36M150 60C148 44 162 26 182 34M172 62C176 50 188 44 200 48", "#26100c", 2.8) }) +
        lit(LADY, s, { dx: 5, inside: plane(s) + cheeks(182, 127, 192, 0.45) }) +
        eyes(135, 184, 154, { w: 15, h: 11, iris: "#55783f", bag: 0.12, lash: 1, skin: s[2], lid: 0.22, look: [1, 0] }) +
        brow(134, 131, -1, { h: 6, w: 16, tilt: -1, arch: 6, color: "#40231a" }) + brow(186, 129, 1, { h: 6, w: 16, tilt: 0, arch: 9, color: "#40231a" }) + nose(s, 158, 179, 9) +
        fill("M144 196Q153 193 160 195Q168 192 178 193Q172 206 160 206Q150 206 144 196Z", "#b0483f") + line("M141 196Q160 200 183 191", "#5d1a1a", 3) +
        lit("M102 164C86 106 106 52 160 52C214 52 234 106 218 164C216 138 210 124 198 112C186 120 162 114 150 100C143 114 126 120 119 130C110 140 106 150 102 164Z", h, { rim: 6, inside: line("M150 100C147 84 152 70 166 60M150 100C130 106 114 118 108 142M198 112C184 100 176 84 176 68M210 128C206 104 198 82 186 70M114 112C120 90 134 72 150 64", "#26100c", 2.8) + line("M136 84C126 92 120 104 116 116M188 92C194 98 200 106 204 114", "#9a5f3e", 3) }) +
                line("M99 150C84 78 114 36 160 36C206 36 236 78 221 150", INK, 17) + line("M99 150C84 78 114 36 160 36C206 36 236 78 221 150", "#e7e1d8", 11) + line("M94 130C86 74 118 38 158 34", "#f0a552", 3.4) + line("M224 136C230 100 220 66 198 50", "#a49a92", 5) +
        lit("M92 138C106 134 112 140 112 160C112 182 106 190 92 186C78 182 78 142 92 138Z", ["#c9584b", "#8a322c"], { rim: 5 }) + lit("M228 138C214 134 208 140 208 160C208 182 214 190 228 186C242 182 242 142 228 138Z", ["#a8443b", "#742822"], { rim: 0 }),
        { tilt: -6, scale: 1.2, y: 244 }));
  },
  boris() {
    const s = SKIN.rosy, hair = "#2f1d17", G = ["#74804f", "#454e31"];
    const checks = Array.from({ length: 13 }, (_, i) => `M${95 + i * 10} ${87 + ((i - 6.5) / 6.5) ** 2 * 11 + (i % 2 ? 8 : 0)}h10v8h-10z`).join("");
    return svg(
      lit("M-6 326C2 276 56 266 112 252L208 252C264 266 318 276 326 326Z", ["#6b3f2a", "#402318"], { rim: 6, dx: 18 }) + neck(s, 46, 205, 262) +
      lit("M108 246Q160 286 212 246L206 326H114Z", ["#d8cdbb", "#a19283"], { rim: 0, inside: line("M160 280V326", "#8f8071", 3) }) +
      lit("M106 240L80 252L104 326H146Z", ["#8f573a", "#5b3322"], { rim: 5 }) + lit("M214 240L240 252L216 326H174Z", ["#74442d", "#482619"], { rim: 0 }) +
      head(
        ear(106, 156, -1, s) + ear(214, 156, 1, s) +
        lit(MAN, s, { dx: 5, inside: plane(s) + fill("M100 134H220V108H100Z", s[1], 0.8) +
          fill("M100 160C110 176 118 188 130 188Q140 180 160 182Q182 180 192 187C202 188 210 176 220 160V240H100Z", "#4a2c24", 0.42) + cheeks(174, 126, 195, 0.36) }) +
        eyes(135, 186, 150, { w: 14, h: 9, iris: "#4d3420", look: [2, 0], skin: s[2], lid: 0.14 }) +
        brow(134, 131, -1, { h: 11, w: 19, tilt: 3, arch: 4, color: hair }) + brow(187, 127, 1, { h: 11, w: 19, tilt: -1, arch: 9, color: hair }) + nose(s, 159, 178, 15) +
        fill("M136 196Q162 206 192 188Q188 212 166 213Q144 213 136 196Z", "#5a1f1a") + fill("M139 197.500Q162 206 189 190L186 200Q164 209 143 204Z", "#fbf1e6") + line("M133 194Q136 197 137 196.500Q162 206 192 188L195 184", INK, 3.2) +
        fill("M105 118C105 136 107 148 111 158L119 148C117 136 118 128 122 118Z", hair) + fill("M215 118C215 136 213 148 209 158L201 148C203 136 202 128 198 118Z", "#1f120d") +
        // Кепка с шашечками.
        lit("M98 112C80 74 112 44 162 44C214 43 242 74 224 112C190 98 134 98 98 112Z", G, { rim: 7, dx: 14, inside: line("M161 44C156 58 154 70 155 82M114 62C122 70 126 78 127 88M208 60C202 70 198 78 197 88", "#363f27", 2.6) }) +
        lit("M97 100Q160 78 225 100L223 116Q160 98 99 116Z", ["#f0c04a", "#a87a22"], { rim: 4, inside: fill(checks, "#241a14") }) +
        lit("M94 124C92 110 122 102 162 102C204 102 230 112 227 125C216 136 190 122 160 122C130 122 104 136 94 124Z", ["#5a6541", "#333b25"], { rim: 4 }),
        { tilt: 5, scale: 1.3, y: 242 }));
  },
  zhanna() {
    const s = SKIN.pale, h = ["#c4572c", "#7c2d17"], strands = "#6f2612";
    return svg(
      head(lit("M160 48C96 44 84 108 92 150C78 176 88 208 78 236C96 262 128 262 142 246H180C194 262 226 262 242 236C232 208 242 176 228 150C236 108 224 44 160 48Z", [h[0], h[1]], { rim: 7, dx: 12, inside: line("M100 150C90 180 100 208 94 236M112 160C104 190 114 214 110 244M220 150C230 180 220 208 226 236M208 160C216 190 206 214 210 244", strands, 3) }), { tilt: -4, scale: 1.24, y: 242 }) +
      neck(s, 31, 205, 268) +
      lit("M14 326C20 286 64 270 118 256C130 288 190 288 202 256C256 270 300 286 306 326Z", ["#dfe3cf", "#98a083"], { rim: 5, dx: 16 }) +
      lit("M112 330L104 262L122 258L138 300H182L198 258L216 262L208 330Z", ["#5f8a5c", "#38563a"], { rim: 4 }) +
      head(
        lit(LADY, s, { dx: 5, inside: plane(s) + cheeks(182, 127, 192, 0.42) }) +
        eyes(135, 184, 154, { w: 14.5, h: 11, iris: "#4b7f73", bag: 0.25, lash: 1.2, skin: s[2], lid: 0.08, look: [-1, 0] }) +
        brow(134, 131, -1, { h: 5.5, w: 16, tilt: -2, arch: 7, color: "#8c3a1d" }) + brow(186, 131, 1, { h: 5.5, w: 16, tilt: -2, arch: 7, color: "#8c3a1d" }) + nose(s, 158, 179, 9) +
        fill("M139 193Q160 199 181 192Q176 208 160 209Q144 208 139 193Z", "#8c2f2c") + fill("M142 194.500Q160 199.5 178 193.500Q174 200 160 201Q146 200 142 194.500Z", "#fff6ea") + line("M136 191Q139 194 139 193Q160 199 181 192L185 189", INK, 2.8) +
        lit("M98 178C82 112 104 56 160 54C218 54 238 112 222 178C216 160 212 142 206 128C196 114 184 104 176 90C162 112 134 118 120 128C108 142 106 160 98 178Z", h, { rim: 6, inside: line("M176 90C172 78 170 68 172 56M176 90C152 104 126 108 110 140M176 90C158 98 128 100 108 122M176 90C190 104 208 118 214 146", strands, 2.8) + line("M156 66C132 72 116 88 108 106M188 74C202 84 212 100 216 118", "#e98a4e", 3.2) }) +
        // цветок
        `<g transform="translate(212 108)">${fill("M4 14C22 10 34 18 38 32C22 36 10 28 4 14Z", "#6f9a55")}${line("M4 14C22 10 34 18 38 32C22 36 10 28 4 14Z", INK, 2.6)}${[0, 72, 144, 216, 288].map((a) => `<g transform="rotate(${a})">${lit("M0 0C-15 -8 -13 -27 0 -28C13 -27 15 -8 0 0Z", ["#f6ead9", "#d9b9a4"], { rim: 0, lw: 2.6, dx: 3 })}</g>`).join("")}<circle r="8" fill="#e6b04a" stroke="${INK}" stroke-width="2.6"/></g>`,
        { tilt: -4, scale: 1.24, y: 242 }));
  },
  artur() {
    const s = SKIN.olive, h = ["#33272a", "#1a1214"];
    return svg(
      lit("M0 326C6 282 56 268 114 254L206 254C264 268 314 282 320 326Z", ["#78838a", "#454e55"], { rim: 5, dx: 18 }) + neck(s, 38, 205, 266) +
      lit("M116 252Q160 296 204 252L200 276Q160 310 120 276Z", ["#e7e1d8", "#a39a92"], { rim: 0 }) +
      lit("M112 242C80 250 64 268 72 290C100 306 130 312 150 330H170C190 312 220 306 248 290C256 268 240 250 208 242C212 262 190 292 160 300C130 292 108 262 112 242Z", ["#8b979e", "#525c64"], { rim: 5 }) + line("M132 304L130 330M190 304L192 330", "#e7e1d8", 4.5) +
      head(
        ear(107, 156, -1, s) + ear(213, 156, 1, s) +
        lit(MAN, s, { dx: 5, inside: plane(s) + fill("M100 118H220V100H100Z", s[1], 0.8) + fill("M100 158C108 178 118 192 132 192Q146 188 160 188Q176 188 188 191C202 190 212 178 220 158V240H100Z", "#2c1c1a", 0.62) + fill("M150 209Q160 206 170 209L166 214H154Z", s[0], 0.8) }) +
        eyes(135, 185, 152, { w: 13, h: 8.5, iris: "#4a3423", skin: s[2], lid: 0.06 }) + nose(s, 158, 178, 12) +
        fill("M143 199Q152 195 160 197Q168 195 179 196Q172 207 160 207Q149 207 143 199Z", "#a8594a") + line("M140 197Q142 200 144 199.500Q160 203 178 197L183 193", "#43140f", 3) +
        brow(134, 128, -1, { h: 9, w: 18, tilt: 0, color: h[1] }) + brow(187, 124, 1, { h: 9, w: 18, tilt: -1, arch: 8, color: h[1] }) +
        // очки
        `<g stroke="#15100f" stroke-width="5.5" stroke-linejoin="round" fill="#a9e0dc" fill-opacity=".07"><path d="M111 138H156L153 163Q151 170 144 170H122Q115 170 114 163Z"/><path d="M165 138H210L207 163Q206 170 199 170H177Q170 170 168 163Z"/></g>` + line("M155 145Q160.5 141 166 145M111 143L104 140M210 143L216 140", "#15100f", 5) + fill("M119 142H132L122 160Z M173 142H186L176 160Z", "#fff", 0.2) +
        lit("M103 144C96 126 98 108 102 98C92 84 104 66 120 66C122 52 142 44 158 50C170 40 194 44 200 56C218 56 230 76 220 94C226 110 222 128 217 144C213 134 212 126 210 118C198 120 190 112 186 104C178 114 162 114 154 106C146 116 130 116 124 110C114 116 108 130 103 144Z", h, { rim: 6, inside: line("M120 66C116 76 118 88 126 94M158 50C148 58 146 74 152 84M200 56C190 62 184 76 188 88M102 98C106 104 112 106 118 104M220 94C214 100 208 102 202 100", "#0c0708", 3) + line("M132 62C126 70 126 78 130 84M176 54C168 62 166 72 170 80", "#75595a", 3.2) }),
        { tilt: 0, scale: 1.27, y: 242 }));
  },
  marina() {
    const s = SKIN.fair, h = ["#2f2528", "#171012"], W = ["#f1ede4", "#b0a7a0"];
    return svg(
      head(lit("M160 52C104 50 92 100 94 146C94 172 92 194 88 208C104 218 122 214 130 204H190C198 214 216 218 232 208C228 194 226 172 226 146C228 100 216 50 160 52Z", h, { rim: 7, dx: 10 }), { tilt: 0, scale: 1.27, y: 240 }) +
      lit("M4 326C10 284 58 268 114 254L206 254C262 268 310 284 316 326Z", W, { rim: 5, dx: 18 }) + neck(s, 33, 205, 264) +
      lit("M118 254L160 316L202 254L212 332H108Z", ["#5fa39a", "#386a66"], { rim: 0 }) + fill("M127 262L160 306L193 262Q160 280 127 262Z", s[1]) + line("M122 256L160 310L198 256", INK, 3) +
      lit("M112 246L82 262L96 292L88 300L122 332H140Z", ["#faf6ee", "#c2b8ae"], { rim: 5 }) + lit("M208 246L238 262L224 292L232 300L198 332H180Z", ["#d8d0c6", "#a0978f"], { rim: 0 }) +
      line("M104 256C96 292 108 316 124 334M216 256C224 290 220 304 214 314", INK, 9.5) + line("M104 256C96 292 108 316 124 334M216 256C224 290 220 304 214 314", "#4f5f73", 5) + `<circle cx="213" cy="318" r="12" fill="#c9ced2" stroke="${INK}" stroke-width="3"/><circle cx="213" cy="318" r="5.5" fill="#7f8a93"/>` +
      head(
        lit(LADY, s, { dx: 5, inside: plane(s) + cheeks(183, 127, 192, 0.28) }) +
        eyes(135, 185, 154, { w: 14.5, h: 9.5, iris: "#5a3b26", bag: 0.25, lash: 1, skin: s[2], lid: 0.08 }) +
        brow(134, 133, -1, { h: 6, w: 17, tilt: 0, arch: 6, color: h[1] }) + brow(186, 133, 1, { h: 6, w: 17, tilt: 0, arch: 6, color: h[1] }) + nose(s, 158, 179, 9) +
        fill("M143 195Q152 191.5 160 194Q168 191.5 178 194Q172 204 160 204Q149 204 143 195Z", "#b14d45") + line("M140 193Q143 196 145 195.500Q160 199 176 195L181 191", "#5d1a1a", 2.8) +
        lit("M94 196C90 172 90 150 94 132C96 84 120 56 162 56C206 56 226 88 226 132C230 150 230 172 226 196C216 190 211 176 210 156C208 140 206 128 200 118C176 120 146 112 134 92C130 112 118 126 112 140C110 164 106 186 94 196Z", h, { rim: 6, inside: line("M134 92C136 80 142 70 152 62M134 92C122 104 110 120 104 142M134 92C152 106 176 110 196 106M148 76C166 88 190 92 206 90", "#090607", 2.8) + line("M116 92C108 104 104 118 102 132M176 68C194 74 206 86 212 102", "#6d5a60", 3.2) }),
        { tilt: 0, scale: 1.27, y: 240 }));
  },
  rustam() {
    const s = SKIN.tan, h = ["#2a1e1b", "#130c0b"], W = ["#f0ebe1", "#aea59c"];
    return svg(
      lit("M0 326C6 280 56 264 112 250L208 250C264 264 314 280 320 326Z", W, { rim: 5, dx: 18, inside: line("M58 280C70 296 74 312 74 330M262 280C250 296 246 312 246 330", "#9a9087", 3) }) + neck(s, 42, 205, 250) +
      lit("M110 238Q160 268 210 238L214 280Q160 312 106 280Z", ["#faf6ee", "#b9afa5"], { rim: 5, dx: 12 }) + line("M160 262V326M160 292C176 300 190 312 196 330", "#9a9087", 3) +
      head(
        ear(107, 154, -1, s) + ear(213, 154, 1, s) +
        lit("M108 134C106 96 126 72 160 72C194 72 214 96 212 134C212 162 210 178 202 194L178 220Q160 228 142 220L118 194C110 178 108 162 108 134Z", s, { dx: 5, inside: plane(s) + fill("M100 156C110 176 116 190 128 190Q138 183 160 184Q182 183 192 190C204 190 210 176 220 156V240H100Z", h[1], 0.88) }) +
        eyes(135, 185, 149, { w: 14.5, h: 9, iris: "#3a2417", skin: s[2], lid: 0.12, look: [1, 0] }) +
        brow(135, 132, -1, { h: 10, w: 19, tilt: 5, arch: 3, color: h[1] }) + brow(186, 131, 1, { h: 10, w: 19, tilt: 5, arch: 4, color: h[1] }) + nose(s, 158, 177, 12) +
        fill("M143 199Q152 195.5 160 197Q170 194 181 194Q174 206 161 206Q149 206 143 199Z", "#a95e4c") + line("M139 198Q142 200 144 199.500Q160 202 181 194L186 189", "#32100d", 3.2) +
        lit("M102 144C92 116 92 78 120 62C126 46 150 40 168 44C196 40 222 54 224 78C234 98 228 122 218 144C216 130 212 118 206 108C198 96 186 90 174 92C166 96 160 104 162 118C152 112 148 102 150 94C132 92 120 100 114 112C109 122 106 132 102 144Z", h, { rim: 7, inside: line("M150 94C146 80 150 62 168 44M174 92C168 78 174 62 192 54M206 108C206 92 206 78 214 66M126 98C122 84 126 70 138 58M110 122C106 106 106 92 112 80", "#0b0605", 2.8) + line("M134 72C130 80 130 86 132 92M182 66C180 74 182 82 186 88M160 62C156 70 156 78 158 86", "#6a4c42", 3.2) }),
        { tilt: 5, scale: 1.27, y: 238 }) +
      // рапира
      line("M247 330L267 20", INK, 11) + line("M247 330L267 20", "#cfd6da", 6) + line("M250 300L266 28", "#fff", 2, 0.8) + lit("M228 300C230 282 264 280 270 296C270 312 234 318 228 300Z", BRASS));
  },
  lev() {
    const s = SKIN.rosy, h = ["#ece7df", "#a9a19b"];
    return svg(
      lit("M0 326C6 282 56 268 112 254L208 254C264 268 314 282 320 326Z", ["#5b6549", "#363d2b"], { rim: 5, dx: 18, inside: line("M40 290L70 330M20 310L36 330M280 290L250 330", "#2b3122", 2.6, 0.8) }) + neck(s, 42, 205, 262) +
      lit("M114 246L160 292L206 246L212 332H108Z", ["#f1ece2", "#b2a89e"], { rim: 0 }) + lit("M110 244L74 258L118 332H142Z", ["#6e7a58", "#424a34"], { rim: 5 }) + lit("M210 244L246 258L202 332H178Z", ["#556046", "#353c29"], { rim: 0 }) +
      head(
        ear(106, 154, -1, s) + ear(214, 154, 1, s) +
        lit("M107 132C104 90 126 62 160 62C194 62 216 90 213 132C213 162 210 180 200 198C190 214 175 224 160 224C145 224 130 214 120 198C110 180 107 162 107 132Z", s, { dx: 5, inside: plane(s) + cheeks(174, 126, 195, 0.5) + line("M136 108Q160 102 186 108M142 97Q160 92 180 97", s[2], 2.2, 0.65) + fill("M132 72Q144 66 154 68Q138 76 130 88Z", "#fff", 0.45) }) +
        eyes(136, 185, 149, { w: 13, h: 8, iris: "#54707c", skin: s[2], lid: 0.12 }) +
        brow(134, 127, -1, { h: 11, w: 19, tilt: -3, arch: 6, color: "#d9d2ca" }) + brow(187, 127, 1, { h: 11, w: 19, tilt: -3, arch: 6, color: "#c0b8b0" }) + nose(s, 159, 176, 14) +
        `<g fill="#fff" fill-opacity=".14" stroke="#3a2a22" stroke-width="3.8"><circle cx="135" cy="151" r="19.5"/><circle cx="185" cy="151" r="19.5"/></g>` + line("M154 148Q160 144 166 148M115 148L107 145M205 148L213 145", "#3a2a22", 3.6) +
        lit("M118 96C100 92 88 108 92 124C84 134 88 150 98 154L112 156C110 138 110 114 118 96Z", h, { rim: 5 }) + lit("M202 96C220 92 232 108 228 124C236 134 232 150 222 154L208 156C210 138 210 114 202 96Z", [h[1], "#857d78"], { rim: 0 }) +
        lit("M104 160C98 188 108 214 122 226C128 240 146 250 160 250C174 250 192 240 198 226C212 214 222 188 216 160C208 178 198 188 188 188C180 180 168 180 160 186C152 180 140 180 132 188C122 188 112 178 104 160Z", h, { rim: 5, inside: line("M118 190C122 206 130 218 140 226M136 204C140 220 150 232 156 240M184 204C180 220 170 232 166 240M202 190C198 206 192 216 184 224", "#938b85", 2.8) }) +
        fill("M142 200Q160 207 180 198Q174 211 160 211Q148 211 142 200Z", "#7c2f2a") + lit("M160 184C148 178 134 184 124 196C138 204 152 202 160 194C168 202 182 204 196 196C186 184 172 178 160 184Z", ["#f7f3ec", "#bbb3ac"], { rim: 0, dx: 5 }),
        { tilt: -3, scale: 1.27, y: 238 }) +
      lit("M160 290L118 274V312ZM160 290L202 274V312Z", ["#a8363a", "#6b1f26"], { rim: 4 }) + lit("M150 282H170V300H150Z", ["#c24c4c", "#7c272c"], { rim: 0 }));
  },
  vera() {
    const s = SKIN.fair, h = ["#dcb465", "#9b7230"], strands = "#86602a";
    const braid = [0, 1, 2, 3, 4].map((i) => { const x = 236 + i * 4, y = 158 + i * 31; return lit(`M${x} ${y}C${x - 20} ${y + 4} ${x - 24} ${y + 30} ${x - 1} ${y + 43}C${x + 22} ${y + 32} ${x + 22} ${y + 8} ${x} ${y}Z`, h, { rim: 4, dx: 7, inside: line(`M${x + 1} ${y + 8}Q${x + 9} ${y + 22} ${x} ${y + 36}`, strands, 2.4) }); });
    return svg(
      braid[0] +
      lit("M4 326C10 284 58 268 114 254L206 254C262 268 310 284 316 326Z", ["#b23a3f", "#6f2029"], { rim: 5, dx: 18, inside: line("M52 262L40 330M66 260L54 330M268 262L280 330M254 260L266 330", "#f3ebdf", 6) }) + neck(s, 33, 205, 262) +
      lit("M112 240Q160 288 208 240L216 274Q186 296 166 330H154Q134 296 104 274Z", ["#c84b4e", "#7f262e"], { rim: 5 }) + line("M160 292V330", "#f3ebdf", 3.5) + line("M108 262Q136 282 156 318M212 262Q184 282 164 318", "#f3ebdf", 3.5) +
      braid.slice(1).join("") +
      head(
        ear(112, 160, -1, s) + ear(208, 160, 1, s) +
        lit(LADY, s, { dx: 5, inside: plane(s) + cheeks(182, 127, 192, 0.25) }) +
        eyes(135, 185, 153, { w: 14.5, h: 9.5, iris: "#4a7391", bag: 0.25, lash: 1, skin: s[2], lid: 0.12 }) +
        brow(135, 132, -1, { h: 6.5, w: 17, tilt: 3, arch: 4, color: "#8d6630" }) + brow(186, 130, 1, { h: 6.5, w: 17, tilt: 2, arch: 7, color: "#8d6630" }) + nose(s, 158, 178, 9) +
        fill("M143 195Q152 191.5 160 194Q168 191.5 178 193Q172 204 160 204Q149 204 143 195Z", "#b85149") + line("M140 194Q142 196.5 144 196Q160 199 178 193L182 189", "#5d1a1a", 2.8) +
        lit("M102 160C84 100 106 46 158 46C214 46 236 100 218 160C216 142 212 128 206 118C194 114 180 104 172 90C160 108 136 112 122 120C112 128 106 142 102 160Z", h, { rim: 6, inside: line("M172 90C166 78 164 64 168 50M172 90C150 104 124 108 110 132M168 80C148 88 122 96 108 118M206 118C196 100 186 76 184 54M212 132C210 106 204 82 196 66", strands, 2.6) + line("M150 60C132 70 118 84 112 100M196 84C204 94 208 104 211 116", "#f5da97", 3.2) }) +
        line("M104 156C100 168 101 180 106 190", h[0], 4.5),
        { tilt: 3, scale: 1.27, y: 238 }));
  },
  atom: () => svg(
    lit("M10 326C14 288 58 274 108 266L212 266C262 274 306 288 310 326Z", STEEL, { rim: 5, dx: 18, inside: line("M66 284V330M254 284V330", "#5d676c", 3) + fill("M84 300a5 5 0 1 0 .1 0ZM236 300a5 5 0 1 0 .1 0Z", "#5d676c") }) +
    lit("M124 236H196V284Q160 298 124 284Z", ["#59656b", "#333c42"], { inside: line("M124 250H196M124 262H196M124 274H196", "#20272b", 3.5) }) + robot(STEEL, BRASS) + SCREEN),
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
mkdirSync(`${OUT}/small`, { recursive: true });

async function bake(name: string, picture: string, size = SIZE): Promise<void> {
  await page.setContent(`<style>*{margin:0}svg{display:block}</style>${picture}`);
  const file = await sharp(await page.screenshot({ omitBackground: true })).resize(size).webp({ quality: 64, alphaQuality: 40, effort: 6, smartSubsample: true }).toBuffer();
  writeFileSync(`${OUT}/${name}.webp`, file);
  console.log(`${name}.webp ${Math.round(file.length / 1024)} КБ`);
}

for (const [name, draw] of Object.entries(BOTS)) {
  await bake(name, draw());
  await bake(`small/${name}`, draw(), SMALL);
}
/** Пункт меню «Боты»: голова робота стоит на клетке, как фигура. Стальная — ты здесь, бронзовая — нет. */
const piece = (metal: string[], trim: string[]) => svg(`<g transform="translate(160 158) scale(1.1) translate(-160 -129)"><g filter="url(#metal)">${robot(metal, trim)}</g>${SCREEN}</g>`);
await bake("w-menu", piece(STEEL, BRASS), 224);
await bake("b-menu", piece(["#a97d43", "#61431b"], ["#8a642d", "#4a3412"]), 224);
await browser.close();
