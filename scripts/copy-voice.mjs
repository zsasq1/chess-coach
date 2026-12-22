/** Кладёт движок живого голоса (ONNX Runtime) туда, откуда его возьмёт браузер. Запускается перед сборкой. */
import { cpSync, mkdirSync } from "node:fs";

const from = "node_modules/onnxruntime-web/dist";
const to = "public/voice";
mkdirSync(to, { recursive: true });
for (const file of ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) cpSync(`${from}/${file}`, `${to}/${file}`);
