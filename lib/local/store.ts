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

async function table(name: Table, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const base = await open();
  try {
    return base.transaction(name, mode).objectStore(name);
  } catch {
    // Телефон закрывает базу, пока сайт в фоне. Без нового открытия до перезагрузки ничего бы не сохранялось.
    opening = null;
    return (await open()).transaction(name, mode).objectStore(name);
  }
}

export const read = async <T>(name: Table, key: IDBValidKey): Promise<T | undefined> => done((await table(name, "readonly")).get(key));
export const readAll = async <T>(name: Table): Promise<T[]> => done((await table(name, "readonly")).getAll());

/** Запись считается сделанной, только когда браузер закончил её целиком: до этого места может не хватить. */
async function change(name: Table, act: (store: IDBObjectStore) => void): Promise<void> {
  const store = await table(name, "readwrite");
  const { transaction } = store;
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    act(store);
    transaction.commit();
  });
}

export const write = (name: Table, value: unknown, key?: IDBValidKey): Promise<void> => change(name, (store) => void store.put(value, key));
export const erase = (name: Table, key: IDBValidKey): Promise<void> => change(name, (store) => void store.delete(key));
