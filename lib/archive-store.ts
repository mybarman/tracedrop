const DATABASE_NAME = 'trace-drop-archives';
const DATABASE_VERSION = 1;
const STORE_NAME = 'archives';

export async function putArchiveBlob(archiveId: string, blob: Blob): Promise<void> {
  const database = await openDatabase();
  await withTransaction(database, 'readwrite', (store) => store.put(blob, archiveId));
}

export async function getArchiveBlob(archiveId: string): Promise<Blob | null> {
  const database = await openDatabase();
  const result = await withTransaction(database, 'readonly', (store) => store.get(archiveId));
  return result instanceof Blob ? result : null;
}

export async function deleteArchiveBlob(archiveId: string): Promise<void> {
  const database = await openDatabase();
  await withTransaction(database, 'readwrite', (store) => store.delete(archiveId));
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open the archive store.'));
  });
}

function withTransaction<T>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    const request = run(store);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Archive store request failed.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Archive store transaction failed.'));
  });
}
