import { useFriendsMark } from "./account";
import { keepConnected, listen } from "./connection";
import { receiveLobby } from "./lobby";
import { receiveTable } from "./table";

let live = false;
/** Подключает друзей один раз на весь сайт. Слушатели встают раньше соединения: первый же список не должен пропасть. */
export function goLive(): void {
  if (live) return;
  live = true;
  useFriendsMark.setState({ on: true });
  listen(receiveTable);
  listen(receiveLobby);
  // Отчёт тяжелее остального: загружается, когда уже пришло первое сообщение.
  let archive: Promise<typeof import("./archive")> | null = null;
  listen((message) => {
    archive ??= import("./archive");
    archive.then(({ receiveArchive }) => receiveArchive(message), () => { archive = null; });
  });
  keepConnected();
}
