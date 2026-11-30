import type { PartConfig, QCReading, WorkerProfile } from './types';

const DB_NAME = 'vaaniqc_db';
const DB_VERSION = 3;

const STORES = {
  PARTS: 'parts',
  WORKERS: 'workers',
  READINGS: 'readings',
  META: 'meta',
} as const;

export const SEED_WORKERS: WorkerProfile[] = [
  { id: 'w-ravi', name: 'Ravi', role: 'CNC Operator', machine: 'CNC-04', language: 'hi-IN' },
  { id: 'w-suresh', name: 'Suresh', role: 'Lathe Operator', machine: 'LTH-02', language: 'ta-IN' },
  { id: 'w-lakshmi', name: 'Lakshmi', role: 'Press Operator', machine: 'PRS-01', language: 'te-IN' },
];

export const SEED_PARTS: PartConfig[] = [
  {
    id: 'p-part1',
    code: 'PT-101',
    name: 'Part 1',
    frequencyMinutes: 15,
    frequencyUnits: 50,
    parameters: [
      {
        id: 'p1-length',
        name: 'Length',
        type: 'numeric',
        nominal: 45.0,
        tolerance: 0.5,
        unit: 'mm',
        voiceAliases: ['length', 'lambai', 'neelam', 'podavu'],
      },
      {
        id: 'p1-breadth',
        name: 'Breadth',
        type: 'numeric',
        nominal: 25.0,
        tolerance: 0.3,
        unit: 'mm',
        voiceAliases: ['breadth', 'width', 'chaudai', 'agalam', 'vedalpu'],
      },
    ],
  },
  {
    id: 'p-part2',
    code: 'PT-102',
    name: 'Part 2',
    frequencyMinutes: 15,
    frequencyUnits: 50,
    parameters: [
      {
        id: 'p2-length',
        name: 'Length',
        type: 'numeric',
        nominal: 60.0,
        tolerance: 0.5,
        unit: 'mm',
        voiceAliases: ['length', 'lambai', 'neelam', 'podavu'],
      },
      {
        id: 'p2-surface',
        name: 'Surface Finish',
        type: 'passfail',
        unit: '',
        voiceAliases: ['surface', 'finish', 'surface finish', 'satah'],
      },
    ],
  },
];

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion = event.oldVersion;
      if (!db.objectStoreNames.contains(STORES.PARTS)) {
        db.createObjectStore(STORES.PARTS, { keyPath: 'id' });
      } else if (oldVersion < 2) {
        req.transaction?.objectStore(STORES.PARTS).clear();
      }

      if (!db.objectStoreNames.contains(STORES.WORKERS)) {
        db.createObjectStore(STORES.WORKERS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.READINGS)) {
        db.createObjectStore(STORES.READINGS, { keyPath: 'id' });
      } else if (oldVersion < 2) {
        req.transaction?.objectStore(STORES.READINGS).clear();
      }

      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function putItem<T>(storeName: string, item: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putMany<T>(storeName: string, items: T[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function initAndLoadDB(): Promise<{
  workers: WorkerProfile[];
  parts: PartConfig[];
  readings: QCReading[];
}> {
  let [workers, parts, readings] = await Promise.all([
    getAllFromStore<WorkerProfile>(STORES.WORKERS),
    getAllFromStore<PartConfig>(STORES.PARTS),
    getAllFromStore<QCReading>(STORES.READINGS),
  ]);

  if (workers.length === 0) {
    workers = SEED_WORKERS;
    await putMany(STORES.WORKERS, workers);
  }
  if (parts.length === 0) {
    parts = SEED_PARTS;
    await putMany(STORES.PARTS, parts);
  }

  readings.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  return { workers, parts, readings };
}

export async function saveWorker(worker: WorkerProfile): Promise<void> {
  await putItem(STORES.WORKERS, worker);
}

export async function savePart(part: PartConfig): Promise<void> {
  await putItem(STORES.PARTS, part);
}

export async function deletePartFromDB(partId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.PARTS, 'readwrite');
    tx.objectStore(STORES.PARTS).delete(partId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveReading(reading: QCReading): Promise<void> {
  await putItem(STORES.READINGS, reading);
}

export async function saveReadingsBatch(readings: QCReading[]): Promise<void> {
  await putMany(STORES.READINGS, readings);
}

export async function deleteReadingsFromDB(readingIds: string[]): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.READINGS, 'readwrite');
    const store = tx.objectStore(STORES.READINGS);
    for (const id of readingIds) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllReadingsFromDB(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.READINGS, 'readwrite');
    tx.objectStore(STORES.READINGS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
