/** Данные сайта в самом браузере (IndexedDB). */
type Table = "games" | "puzzles" | "values";

let opening: Promise<IDBDatabase> | null = null;

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open(): Promise<IDBDatabase> {
  opening ??= (() => {
    const request = indexedDB.open("chess-coach", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("games", { keyPath: "id" });
      request.result.createObjectStore("puzzles", { keyPath: "id", autoIncrement: true });
      request.result.createObjectStore("values");
    };
    // Просим браузер не удалять партии при нехватке места.
    void navigator.storage?.persist?.().catch(() => false);
    return done(request);
  })();
  opening.catch(() => (opening = null));
  return opening;
}

const table = async (name: Table, mode: IDBTransactionMode): Promise<IDBObjectStore> =>
  (await open()).transaction(name, mode).objectStore(name);

export const read = async <T>(name: Table, key: IDBValidKey): Promise<T | undefined> => done((await table(name, "readonly")).get(key));
export const readAll = async <T>(name: Table): Promise<T[]> => done((await table(name, "readonly")).getAll());
export const write = async (name: Table, value: unknown, key?: IDBValidKey): Promise<void> => {
  await done((await table(name, "readwrite")).put(value, key));
};
export const erase = async (name: Table, key: IDBValidKey): Promise<void> => {
  await done((await table(name, "readwrite")).delete(key));
};
