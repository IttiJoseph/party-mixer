/** Everything the app remembers between visits, kept by the browser on this computer. */

const NAME = 'party-mixer';
const STORES = ['saved', 'looks'] as const;
type Store = (typeof STORES)[number];

let opening: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  opening ??= new Promise((done, fail) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => STORES.forEach((store) => request.result.createObjectStore(store));
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
  return opening;
}

async function act<T>(store: Store, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await database()).transaction(store, mode);
  const request = work(transaction.objectStore(store));
  // Nothing more comes, so it needn't wait to find that out, which matters when the page is being closed.
  // When reading, the browser may then say it is complete before it has handed over a big result.
  if (mode === 'readwrite') transaction.commit();
  return new Promise((done, fail) => {
    transaction.oncomplete = () => done(request.result);
    transaction.onerror = transaction.onabort = () => fail(transaction.error ?? new Error('Not saved'));
  });
}

export const read = <T>(store: Store, key: string) => act<T | undefined>(store, 'readonly', (s) => s.get(key));
export const write = (store: Store, key: string, value: unknown) => act(store, 'readwrite', (s) => s.put(value, key));
export async function readAll<T>(store: Store): Promise<Map<string, T>> {
  const [keys, values] = await Promise.all([
    act(store, 'readonly', (s) => s.getAllKeys()),
    act<T[]>(store, 'readonly', (s) => s.getAll()),
  ]);
  return new Map(keys.map((key, i) => [String(key), values[i]]));
}
