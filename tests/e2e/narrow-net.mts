import { createServer as createSite } from "node:http";
import { connect, createServer, type Socket } from "node:net";

/**
 * Интернет некоторых российских операторов: соединение с зарубежным сервером молча замирает,
 * когда через него прошло немного данных. Новое соединение снова работает.
 * Здесь нет шифрования, поэтому его доля — около 5 КБ и 6 пакетов — вычтена заранее.
 *
 * PORT — замирает после 16 КБ или 25 пакетов.
 * PORT + 1 — самая плохая сеть из журнала сервера: после входа проходит ещё пара сообщений, и ответы больше не приходят.
 * Ответ на ней идёт почти полсекунды, а подключение — больше секунды.
 * PORT + 2 — обычная сеть, которую можно выключить: на PORT + 3 есть /off и /on.
 */
const { PORT, TARGET_PORT } = process.env;
const first = Number(PORT);
let off = false;
const cables = new Set<() => void>();

function net(port: number, name: string, limit: { bytes: number; down: number; up: number }, { plug = false, delay = 0 } = {}): void {
  let frozen = 0;
  createServer((client: Socket) => {
    const server = connect(Number(TARGET_PORT), "127.0.0.1");
    let bytes = 0, down = 0, up = 0, cut = plug && off;
    const unplug = () => { cut = true; };
    if (plug) cables.add(unplug);
    const open = () => !cut && bytes <= limit.bytes && down <= limit.down && up <= limit.up;
    let told = false;
    const pass = (to: Socket, data: Buffer) => {
      if (open()) return void (delay ? setTimeout(() => to.write(data), delay) : to.write(data));
      if (!told && !plug) console.log(`${name}: замерло соединений ${++frozen}`);
      told = true;
    };
    // Шифрование перед первым запросом ходит туда и обратно ещё дважды.
    client.on("data", (data) => { if (up++ || !delay) pass(server, data); else setTimeout(() => pass(server, data), delay * 4); });
    server.on("data", (data) => { down++; bytes += data.length; pass(client, data); });
    // О разрыве после заморозки тоже никто не узнаёт.
    client.on("close", () => { cables.delete(unplug); server.destroy(); });
    server.on("close", () => open() && client.destroy());
    client.on("error", () => undefined);
    server.on("error", () => undefined);
  }).listen(port, "127.0.0.1");
}
net(first, "узкая сеть", { bytes: 10_500, down: 19, up: 19 });
// Ответ на подключение, приветствие, «ok» и ещё два сообщения.
net(first + 1, "самая узкая сеть", { bytes: Infinity, down: 5, up: Infinity }, { delay: 210 });
net(first + 2, "сеть с выключателем", { bytes: Infinity, down: Infinity, up: Infinity }, { plug: true });
createSite(({ url }, reply) => {
  off = url === "/off";
  if (off) cables.forEach((unplug) => unplug());
  reply.end(url);
}).listen(first + 3, "127.0.0.1");
