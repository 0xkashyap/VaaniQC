import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Wifi, WifiOff, PlayCircle, HardHat, ClipboardCheck } from 'lucide-react';
import type {
  AppMode,
  LanguageCode,
  PartConfig,
  QCReading,
  SyncBadgeState,
  WorkerProfile,
} from './types';
import {
  clearAllReadingsFromDB,
  deletePartFromDB,
  deleteReadingsFromDB,
  initAndLoadDB,
  savePart,
  saveReading,
  saveReadingsBatch,
  saveWorker,
} from './db';
import { WorkerView } from './components/WorkerView';
import { SupervisorView } from './components/SupervisorView';

export function App() {
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<AppMode>('worker');
  const [workers, setWorkers] = useState<WorkerProfile[]>([]);
  const [activeWorkerId, setActiveWorkerId] = useState<string>('w-ravi');
  const [parts, setParts] = useState<PartConfig[]>([]);
  const [activePartId, setActivePartId] = useState<string>('p-br204');
  const [readings, setReadings] = useState<QCReading[]>([]);

  const [isOffline, setIsOffline] = useState(false);
  const [syncPhase, setSyncPhase] = useState<'idle' | 'syncing' | 'synced'>('idle');
  const [demoTriggerCount, setDemoTriggerCount] = useState(0);

  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    initAndLoadDB().then((data) => {
      setWorkers(data.workers);
      setParts(data.parts);
      setReadings(data.readings);
      if (data.workers.length > 0) setActiveWorkerId(data.workers[0].id);
      if (data.parts.length > 0) setActivePartId(data.parts[0].id);
      setLoaded(true);
    });
  }, []);

  const queuedReadings = useMemo(
    () => readings.filter((r) => !r.synced),
    [readings]
  );

  // When reconnecting from offline with queued records, run 3s simulated sync
  const handleToggleOffline = useCallback(
    (nextOffline: boolean) => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }

      setIsOffline(nextOffline);

      if (!nextOffline) {
        const unsynced = readings.filter((r) => !r.synced);
        if (unsynced.length > 0) {
          setSyncPhase('syncing');
          syncTimerRef.current = window.setTimeout(async () => {
            const updated = unsynced.map((r) => ({ ...r, synced: true }));
            await saveReadingsBatch(updated);
            setReadings((prev) =>
              prev.map((r) => (r.synced ? r : { ...r, synced: true }))
            );
            setSyncPhase('synced');
            syncTimerRef.current = window.setTimeout(() => {
              setSyncPhase('idle');
            }, 3500);
          }, 3000);
        } else {
          setSyncPhase('idle');
        }
      } else {
        setSyncPhase('idle');
      }
    },
    [readings]
  );

  const syncBadge: SyncBadgeState = useMemo(() => {
    if (isOffline) {
      return { status: 'offline', queuedCount: queuedReadings.length };
    }
    if (syncPhase === 'syncing') {
      return { status: 'syncing', queuedCount: queuedReadings.length };
    }
    if (syncPhase === 'synced') {
      return { status: 'synced', queuedCount: 0 };
    }
    return { status: 'online', queuedCount: queuedReadings.length };
  }, [isOffline, queuedReadings.length, syncPhase]);

  const activeWorker = useMemo(
    () => workers.find((w) => w.id === activeWorkerId) || workers[0],
    [activeWorkerId, workers]
  );

  const activePart = useMemo(
    () => parts.find((p) => p.id === activePartId) || parts[0],
    [activePartId, parts]
  );

  const handleChangeLanguage = useCallback(
    async (lang: LanguageCode) => {
      if (!activeWorker) return;
      const updated = { ...activeWorker, language: lang };
      setWorkers((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
      await saveWorker(updated);
    },
    [activeWorker]
  );

  const handleLogReading = useCallback(
    async (partial: Omit<QCReading, 'id' | 'synced'>) => {
      const full: QCReading = {
        ...partial,
        id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        synced: !isOffline,
      };
      await saveReading(full);
      setReadings((prev) => [...prev, full]);
    },
    [isOffline]
  );

  const handleSavePart = useCallback(async (part: PartConfig) => {
    await savePart(part);
    setParts((prev) => {
      const exists = prev.some((p) => p.id === part.id);
      return exists ? prev.map((p) => (p.id === part.id ? part : p)) : [...prev, part];
    });
    setActivePartId(part.id);
  }, []);

  const handleDeletePart = useCallback(async (partId: string) => {
    await deletePartFromDB(partId);
    setParts((prev) => {
      const remaining = prev.filter((p) => p.id !== partId);
      if (activePartId === partId) {
        setActivePartId(remaining[0]?.id ?? '');
      }
      return remaining;
    });
  }, [activePartId]);

  const handleDeleteReadings = useCallback(async (readingIds: string[]) => {
    if (readingIds.length === 0) return;
    await deleteReadingsFromDB(readingIds);
    const idSet = new Set(readingIds);
    setReadings((prev) => prev.filter((r) => !idSet.has(r.id)));
  }, []);

  const handleClearAllReadings = useCallback(async () => {
    await clearAllReadingsFromDB();
    setReadings([]);
  }, []);

  const handleTriggerDemo = () => {
    setMode('worker');
    setDemoTriggerCount((c) => c + 1);
  };

  if (!loaded || !activeWorker) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xl font-bold text-slate-300">
        Loading VaaniQC…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur px-4 py-2.5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 font-black text-slate-950 text-lg">
              V
            </span>
            <span className="text-xl font-black tracking-tight text-white">
              Vaani<span className="text-amber-400">QC</span>
            </span>
          </div>

          {/* Worker | Supervisor Toggle */}
          <div className="flex items-center rounded-xl border border-slate-700 bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setMode('worker')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-bold transition ${
                mode === 'worker'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <HardHat className="h-4 w-4" />
              Worker
            </button>
            <button
              type="button"
              onClick={() => setMode('supervisor')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-bold transition ${
                mode === 'supervisor'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ClipboardCheck className="h-4 w-4" />
              Supervisor
            </button>
          </div>

          {/* Offline Dead-Zone Toggle + Demo Mode */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleToggleOffline(!isOffline)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-bold transition ${
                isOffline
                  ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                  : syncPhase === 'synced'
                    ? 'border-green-500 bg-green-600/20 text-green-300'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {isOffline ? <WifiOff className="h-4 w-4" /> : <Wifi className="h-4 w-4 text-green-400" />}
              {isOffline
                ? `Dead Zone (Queued ${queuedReadings.length})`
                : syncPhase === 'syncing'
                  ? `Syncing (${queuedReadings.length})…`
                  : syncPhase === 'synced'
                    ? 'Synced ✓'
                    : 'Online'}
            </button>

            <button
              type="button"
              onClick={handleTriggerDemo}
              className="inline-flex items-center gap-1.5 rounded-xl bg-green-600 hover:bg-green-500 px-3.5 py-1.5 text-sm font-extrabold text-white shadow"
            >
              <PlayCircle className="h-4 w-4" />
              Demo mode
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="p-4">
        {mode === 'worker' ? (
          <WorkerView
            workers={workers}
            activeWorker={activeWorker}
            onSelectWorker={setActiveWorkerId}
            onChangeLanguage={handleChangeLanguage}
            parts={parts}
            activePart={activePart}
            onSelectPart={setActivePartId}
            onSwitchToSupervisor={() => setMode('supervisor')}
            isOffline={isOffline}
            onToggleOffline={handleToggleOffline}
            syncBadge={syncBadge}
            onLogReading={handleLogReading}
            demoTriggerCount={demoTriggerCount}
          />
        ) : (
          <SupervisorView
            parts={parts}
            activePart={activePart}
            onSelectActivePart={setActivePartId}
            onSavePart={handleSavePart}
            onDeletePart={handleDeletePart}
            onDeleteReadings={handleDeleteReadings}
            onClearAllReadings={handleClearAllReadings}
            workers={workers}
            readings={readings}
          />
        )}
      </main>
    </div>
  );
}

export default App;
