import { connect, createServer } from "node:net";

/**
 * Интернет некоторых российских операторов: соединение с зарубежным сервером молча замирает,
 * когда через него прошло примерно 16 КБ или 25 пакетов. Новое соединение снова работает.
 * Здесь нет шифрования, поэтому его доля — около 5 КБ и 6 пакетов — вычтена заранее.
 */
const BYTES = 10_500;
const PACKETS = 19;
const { PORT, TARGET_PORT } = process.env;
let frozen = 0;

createServer((client) => {
  const server = connect(Number(TARGET_PORT), "127.0.0.1");
  let bytes = 0, down = 0, up = 0;
  const open = () => bytes <= BYTES && down <= PACKETS && up <= PACKETS;
  let told = false;
  const pass = (to: typeof server, data: Buffer) => {
    if (open()) return void to.write(data);
    if (!told) console.log(`замерло соединений: ${++frozen}`);
    told = true;
  };
  client.on("data", (data) => { up++; pass(server, data); });
  server.on("data", (data) => { down++; bytes += data.length; pass(client, data); });
  // О разрыве после заморозки тоже никто не узнаёт.
  client.on("close", () => server.destroy());
  server.on("close", () => open() && client.destroy());
  client.on("error", () => undefined);
  server.on("error", () => undefined);
}).listen(Number(PORT), "127.0.0.1");
