import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Plus,
  Settings,
  Siren,
  Trash2,
  Users,
  Activity,
  Clock,
  Save,
} from 'lucide-react';
import type { ParameterConfig, PartConfig, QCReading, WorkerProfile } from '../types';
import { playCriticalAlertSound } from '../audio';

interface SupervisorViewProps {
  parts: PartConfig[];
  activePart: PartConfig | undefined;
  onSelectActivePart: (partId: string) => void;
  onSavePart: (part: PartConfig) => Promise<void>;
  onDeletePart: (partId: string) => Promise<void>;
  onDeleteReadings: (readingIds: string[]) => Promise<void>;
  onClearAllReadings: () => Promise<void>;
  workers: WorkerProfile[];
  readings: QCReading[];
}

function createEmptyPartTemplate(): PartConfig {
  return {
    id: `part-${Date.now()}`,
    code: '',
    name: '',
    frequencyMinutes: 15,
    frequencyUnits: 50,
    parameters: [
      {
        id: `param-${Date.now()}`,
        name: 'Length',
        type: 'numeric',
        nominal: 45.0,
        tolerance: 0.5,
        unit: 'mm',
        voiceAliases: ['length'],
      },
    ],
  };
}

export const SupervisorView: React.FC<SupervisorViewProps> = ({
  parts,
  activePart,
  onSelectActivePart,
  onSavePart,
  onDeletePart,
  onDeleteReadings,
  onClearAllReadings,
  workers,
  readings,
}) => {
  const [tab, setTab] = useState<'dashboard' | 'config'>(() =>
    parts.length === 0 ? 'config' : 'dashboard'
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Config editor state
  const [editingPart, setEditingPart] = useState<PartConfig>(() =>
    activePart ? structuredClone(activePart) : createEmptyPartTemplate()
  );
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (activePart) {
      setEditingPart(structuredClone(activePart));
    }
  }, [activePart]);

  // Alert calculation: inspect most recent readings
  const alertStatus = useMemo(() => {
    if (readings.length === 0) return 'none' as const;
    const latest = readings[readings.length - 1];
    const prev = readings.length >= 2 ? readings[readings.length - 2] : null;
    if (
      latest.status === 'OUT_OF_SPEC' &&
      prev &&
      prev.status === 'OUT_OF_SPEC'
    ) {
      return 'critical' as const;
    }
    if (latest.status === 'OUT_OF_SPEC' || latest.status === 'UNRECORDED_MANUAL') {
      return 'warning' as const;
    }
    return 'none' as const;
  }, [readings]);

  const prevAlertRef = useRef<string>('none');
  useEffect(() => {
    if (alertStatus === 'critical' && prevAlertRef.current !== 'critical') {
      playCriticalAlertSound();
    }
    prevAlertRef.current = alertStatus;
  }, [alertStatus]);

  // KPI metrics (calculated strictly from available entries)
  const kpis = useMemo(() => {
    const total = readings.length;
    const outOfSpec = readings.filter((r) => r.status === 'OUT_OF_SPEC').length;
    const passCount = readings.filter((r) => r.status === 'PASS').length;
    const passRate = total > 0 ? Math.round((passCount / total) * 1000) / 10 : null;
    const activeWorkerCount = new Set(readings.map((r) => r.workerId)).size;
    return { total, outOfSpec, passRate, activeWorkerCount };
  }, [readings]);

  // Length-over-time series
  const lengthSeries = useMemo(() => {
    if (!activePart) return { param: null, points: [] as QCReading[] };
    const lengthParam = activePart.parameters.find((p) => p.name.toLowerCase().includes('length')) ||
      activePart.parameters.find((p) => p.type === 'numeric');
    if (!lengthParam) return { param: null, points: [] as QCReading[] };
    const points = readings
      .filter((r) => r.parameterId === lengthParam.id && typeof r.value === 'number')
      .slice(-24);
    return { param: lengthParam, points };
  }, [activePart, readings]);

  // Missed checks / flagged items (from available entries)
  const missedChecks = useMemo(() => {
    if (readings.length === 0) {
      return { workerOverdue: [] as { worker: WorkerProfile; elapsedMin: number; overdue: boolean }[], unrecorded: [] as QCReading[] };
    }
    const now = Date.now();
    const freqMs = (activePart?.frequencyMinutes ?? 15) * 60_000;
    const workerOverdue = workers
      .map((w) => {
        const workerReadings = readings.filter((r) => r.workerId === w.id);
        if (workerReadings.length === 0) return { worker: w, elapsedMin: 0, overdue: false };
        const last = workerReadings[workerReadings.length - 1];
        const elapsedMin = Math.round((now - new Date(last.timestamp).getTime()) / 60_000);
        const overdue = now - new Date(last.timestamp).getTime() > freqMs;
        return { worker: w, elapsedMin, overdue };
      })
      .filter((x) => x.overdue);

    const unrecorded = readings
      .filter((r) => r.status === 'UNRECORDED_MANUAL' || r.status === 'SKIPPED')
      .slice(-8)
      .reverse();

    return { workerOverdue, unrecorded };
  }, [activePart?.frequencyMinutes, readings, workers]);

  const handleExportCSV = () => {
    const header = [
      'timestamp',
      'worker',
      'part',
      'parameter',
      'value',
      'unit',
      'status',
      'language',
      'transcript',
      'confidence',
    ];
    const escapeCsv = (v: string | number | null) => {
      const str = v === null || v === undefined ? '' : String(v);
      return `"${str.replace(/"/g, '""')}"`;
    };
    const rows = readings.map((r) =>
      [
        r.timestamp,
        r.workerName,
        r.partName,
        r.parameterName,
        r.value,
        r.unit,
        r.status,
        r.language,
        r.transcript,
        r.confidence,
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaaniqc-readings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSavePartConfig = async () => {
    await onSavePart(editingPart);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleAddNewPart = async () => {
    const newPart: PartConfig = {
      id: `part-${Date.now()}`,
      code: `PT-${Math.floor(100 + Math.random() * 900)}`,
      name: 'New Machined Part',
      frequencyMinutes: 15,
      frequencyUnits: 50,
      parameters: [
        {
          id: `param-${Date.now()}`,
          name: 'Length',
          type: 'numeric',
          nominal: 25.0,
          tolerance: 0.2,
          unit: 'mm',
          voiceAliases: ['length'],
        },
      ],
    };
    await onSavePart(newPart);
    onSelectActivePart(newPart.id);
    setEditingPart(structuredClone(newPart));
  };

  const updateParam = (idx: number, patch: Partial<ParameterConfig>) => {
    setEditingPart((prev) => {
      const next = structuredClone(prev);
      next.parameters[idx] = { ...next.parameters[idx], ...patch };
      return next;
    });
  };

  const addParameter = () => {
    setEditingPart((prev) => ({
      ...prev,
      parameters: [
        ...prev.parameters,
        {
          id: `param-${Date.now()}`,
          name: 'New Parameter',
          type: 'numeric',
          nominal: 10,
          tolerance: 0.1,
          unit: 'mm',
          voiceAliases: [],
        },
      ],
    }));
  };

  const removeParameter = (idx: number) => {
    setEditingPart((prev) => ({
      ...prev,
      parameters: prev.parameters.filter((_, i) => i !== idx),
    }));
  };

  // Chart geometry
  const chartW = 680;
  const chartH = 220;
  const pad = { top: 20, right: 24, bottom: 28, left: 48 };
  const innerW = chartW - pad.left - pad.right;
  const innerH = chartH - pad.top - pad.bottom;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Supervisor Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 px-5 py-4">
        <div>
          <h1 className="text-xl font-extrabold text-white">Supervisor Portal · Meena (QC Lead)</h1>
          <p className="text-sm text-slate-400">
            {parts.length > 0 && activePart ? (
              <>
                Active Part:{' '}
                <select
                  value={activePart.id}
                  onChange={(e) => onSelectActivePart(e.target.value)}
                  className="ml-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-sm font-semibold text-amber-400"
                >
                  {parts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} {p.name}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <span className="text-amber-400 font-semibold">No parts configured yet — add a part below.</span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
              tab === 'dashboard'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Live Dashboard
          </button>
          <button
            type="button"
            onClick={() => setTab('config')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition ${
              tab === 'config'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Settings className="h-4 w-4" />
            Parts &amp; Config
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-4 py-2 text-sm font-bold text-white"
          >
            <Download className="h-4 w-4 text-green-400" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Alert Banner */}
      {alertStatus === 'critical' && (
        <div className="flex items-center justify-between rounded-2xl border-2 border-red-400 bg-red-600 px-5 py-4 text-white shadow-lg">
          <div className="flex items-center gap-3">
            <Siren className="h-7 w-7 animate-pulse" />
            <div>
              <div className="text-lg font-black">Critical – consider line hold</div>
              <div className="text-sm text-red-100">
                2 consecutive out-of-spec readings detected{activePart ? ` on ${activePart.code}` : ''}. Immediate inspection recommended.
              </div>
            </div>
          </div>
        </div>
      )}

      {alertStatus === 'warning' && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-400/60 bg-amber-500/20 px-5 py-3.5 text-amber-200">
          <AlertTriangle className="h-6 w-6 text-amber-400 shrink-0" />
          <div>
            <span className="font-bold text-amber-300">Quality Warning:</span> Latest reading is out of spec or unrecorded. Monitor next check closely.
          </div>
        </div>
      )}

      {tab === 'dashboard' ? (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <div className="flex items-center justify-between text-slate-400 text-sm font-semibold">
                <span>Checks Today</span>
                <Activity className="h-4 w-4 text-amber-400" />
              </div>
              <div className="mt-2 text-3xl font-black text-white">{kpis.total}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <div className="flex items-center justify-between text-slate-400 text-sm font-semibold">
                <span>Pass Rate</span>
                <CheckCircle2 className="h-4 w-4 text-green-500" />
              </div>
              <div className="mt-2 text-3xl font-black text-green-400">
                {kpis.passRate !== null ? `${kpis.passRate}%` : '—'}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <div className="flex items-center justify-between text-slate-400 text-sm font-semibold">
                <span>Out-of-Spec Count</span>
                <AlertTriangle className="h-4 w-4 text-red-500" />
              </div>
              <div className="mt-2 text-3xl font-black text-red-400">{kpis.outOfSpec}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <div className="flex items-center justify-between text-slate-400 text-sm font-semibold">
                <span>Active Workers</span>
                <Users className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 text-3xl font-black text-white">{kpis.activeWorkerCount}</div>
            </div>
          </div>

          {/* Chart + Missed Checks */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Length-over-time Control Chart */}
            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-bold text-white">
                  {lengthSeries.param ? `${lengthSeries.param.name} Over Time` : 'Parameter Over Time'}
                </h2>
                {lengthSeries.param && (
                  <div className="flex items-center gap-4 text-xs font-semibold text-slate-400">
                    <span className="text-red-400">
                      UCL / LCL: {((lengthSeries.param.nominal ?? 0) + (lengthSeries.param.tolerance ?? 0)).toFixed(2)} /{' '}
                      {((lengthSeries.param.nominal ?? 0) - (lengthSeries.param.tolerance ?? 0)).toFixed(2)}{' '}
                      {lengthSeries.param.unit}
                    </span>
                    <span className="text-green-400">
                      Nominal: {lengthSeries.param.nominal} {lengthSeries.param.unit}
                    </span>
                  </div>
                )}
              </div>

              {lengthSeries.param && lengthSeries.points.length > 0 ? (
                (() => {
                  const nom = lengthSeries.param!.nominal ?? 45;
                  const tol = lengthSeries.param!.tolerance ?? 0.5;
                  const ucl = nom + tol;
                  const lcl = nom - tol;
                  const vals = lengthSeries.points.map((p) => Number(p.value));
                  const minY = Math.min(lcl - tol * 0.6, ...vals);
                  const maxY = Math.max(ucl + tol * 0.6, ...vals);
                  const yScale = (v: number) =>
                    pad.top + innerH - ((v - minY) / (maxY - minY || 1)) * innerH;
                  const xScale = (i: number) =>
                    pad.left +
                    (lengthSeries.points.length === 1
                      ? innerW / 2
                      : (i / (lengthSeries.points.length - 1)) * innerW);

                  const polylinePts = lengthSeries.points
                    .map((p, i) => `${xScale(i)},${yScale(Number(p.value))}`)
                    .join(' ');

                  return (
                    <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-auto overflow-visible">
                      {/* Control Limit Band */}
                      <rect
                        x={pad.left}
                        y={yScale(ucl)}
                        width={innerW}
                        height={Math.max(1, yScale(lcl) - yScale(ucl))}
                        fill="rgba(22, 163, 74, 0.1)"
                      />
                      {/* UCL */}
                      <line
                        x1={pad.left}
                        x2={pad.left + innerW}
                        y1={yScale(ucl)}
                        y2={yScale(ucl)}
                        stroke="#DC2626"
                        strokeDasharray="5 4"
                        strokeWidth="1.5"
                      />
                      <text x={4} y={yScale(ucl) + 4} fill="#F87171" fontSize="11">
                        {ucl.toFixed(1)}
                      </text>
                      {/* Nominal */}
                      <line
                        x1={pad.left}
                        x2={pad.left + innerW}
                        y1={yScale(nom)}
                        y2={yScale(nom)}
                        stroke="#16A34A"
                        strokeDasharray="3 3"
                        strokeWidth="1.5"
                      />
                      <text x={4} y={yScale(nom) + 4} fill="#4ADE80" fontSize="11">
                        {nom.toFixed(1)}
                      </text>
                      {/* LCL */}
                      <line
                        x1={pad.left}
                        x2={pad.left + innerW}
                        y1={yScale(lcl)}
                        y2={yScale(lcl)}
                        stroke="#DC2626"
                        strokeDasharray="5 4"
                        strokeWidth="1.5"
                      />
                      <text x={4} y={yScale(lcl) + 4} fill="#F87171" fontSize="11">
                        {lcl.toFixed(1)}
                      </text>

                      {/* Data line */}
                      <polyline
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth="2.5"
                        points={polylinePts}
                      />

                      {/* Data points */}
                      {lengthSeries.points.map((p, i) => {
                        const v = Number(p.value);
                        const out = p.status === 'OUT_OF_SPEC';
                        return (
                          <circle
                            key={p.id}
                            cx={xScale(i)}
                            cy={yScale(v)}
                            r={out ? 6 : 4}
                            fill={out ? '#DC2626' : '#16A34A'}
                            stroke="#0F172A"
                            strokeWidth="1.5"
                          >
                            <title>{`${p.workerName}: ${v} ${p.unit} (${p.status})`}</title>
                          </circle>
                        );
                      })}
                    </svg>
                  );
                })()
              ) : (
                <div className="py-12 text-center text-sm text-slate-500">No numeric readings yet.</div>
              )}
            </div>

            {/* Missed Checks & Unrecorded Flags */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <div className="mb-3 flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-400" />
                <h2 className="text-base font-bold text-white">Missed &amp; Flagged Checks</h2>
              </div>
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {missedChecks.unrecorded.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm"
                  >
                    <div className="font-bold text-amber-300">
                      {r.workerName} · {r.parameterName}
                    </div>
                    <div className="text-xs text-slate-300">
                      {r.status === 'UNRECORDED_MANUAL' ? 'Unrecorded – manual' : 'Skipped'} ·{' '}
                      {new Date(r.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                ))}

                {missedChecks.workerOverdue.map(({ worker, elapsedMin }) => (
                  <div
                    key={worker.id}
                    className="rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-sm"
                  >
                    <div className="font-bold text-white">
                      {worker.name} ({worker.machine})
                    </div>
                    <div className="text-xs text-amber-400">
                      Last check {elapsedMin === 999 ? 'none yet' : `${elapsedMin} min ago`}
                    </div>
                  </div>
                ))}

                {missedChecks.unrecorded.length === 0 && missedChecks.workerOverdue.length === 0 && (
                  <div className="text-sm text-green-400 font-semibold">All stations on schedule ✓</div>
                )}
              </div>
            </div>
          </div>

          {/* Live Feed Table */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Live QC Feed (Newest First)</h2>
                <span className="text-xs text-slate-400">
                  Showing latest {Math.min(25, readings.length)} of {readings.length}
                </span>
              </div>

              {readings.length > 0 && (
                <div className="flex items-center gap-2">
                  {selectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteReadings(Array.from(selectedIds));
                        setSelectedIds(new Set());
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 px-3.5 py-1.5 text-xs font-bold text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Selected ({selectedIds.size})
                    </button>
                  )}

                  {confirmClearAll ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await onClearAllReadings();
                          setSelectedIds(new Set());
                          setConfirmClearAll(false);
                        }}
                        className="rounded-xl bg-red-600 hover:bg-red-500 px-3.5 py-1.5 text-xs font-bold text-white"
                      >
                        Confirm Delete All ({readings.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-600/15 hover:bg-red-600/30 px-3.5 py-1.5 text-xs font-bold text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete All
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              {(() => {
                const visibleRows = [...readings].reverse().slice(0, 25);
                const allVisibleSelected =
                  visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));
                return (
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-950/70 text-xs uppercase text-slate-400">
                      <tr>
                        <th className="px-4 py-3 w-10">
                          <input
                            type="checkbox"
                            aria-label="Select all visible entries"
                            checked={allVisibleSelected}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedIds(new Set(visibleRows.map((r) => r.id)));
                              } else {
                                setSelectedIds(new Set());
                              }
                            }}
                            className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-amber-500"
                          />
                        </th>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-4 py-3">Worker</th>
                        <th className="px-4 py-3">Part</th>
                        <th className="px-4 py-3">Parameter</th>
                        <th className="px-4 py-3">Value</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Lang / Transcript</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {visibleRows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                            No QC entries logged yet.
                          </td>
                        </tr>
                      ) : (
                        visibleRows.map((r) => {
                          const isOut = r.status === 'OUT_OF_SPEC';
                          const isUnrec = r.status === 'UNRECORDED_MANUAL';
                          const isChecked = selectedIds.has(r.id);
                          return (
                            <tr
                              key={r.id}
                              className={
                                isOut
                                  ? 'bg-red-950/60 text-red-100'
                                  : isUnrec
                                    ? 'bg-amber-950/40 text-amber-100'
                                    : 'hover:bg-slate-800/40'
                              }
                            >
                              <td className="px-4 py-2.5">
                                <input
                                  type="checkbox"
                                  aria-label={`Select entry ${r.id}`}
                                  checked={isChecked}
                                  onChange={(e) => {
                                    setSelectedIds((prev) => {
                                      const next = new Set(prev);
                                      if (e.target.checked) {
                                        next.add(r.id);
                                      } else {
                                        next.delete(r.id);
                                      }
                                      return next;
                                    });
                                  }}
                                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-amber-500"
                                />
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap text-slate-300">
                                {new Date(r.timestamp).toLocaleTimeString()}
                              </td>
                              <td className="px-4 py-2.5 font-semibold">{r.workerName}</td>
                              <td className="px-4 py-2.5 text-slate-300">
                                {r.partName}
                                {r.sampleNumber && r.totalSamples && r.totalSamples > 1
                                  ? ` (S${r.sampleNumber}/${r.totalSamples})`
                                  : ''}
                              </td>
                              <td className="px-4 py-2.5 font-semibold">{r.parameterName}</td>
                              <td className="px-4 py-2.5 font-bold">
                                {r.value !== null ? `${r.value} ${r.unit}` : '—'}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                    isOut
                                      ? 'bg-red-600 text-white'
                                      : isUnrec
                                        ? 'bg-amber-500 text-slate-950'
                                        : r.status === 'SKIPPED'
                                          ? 'bg-slate-700 text-slate-300'
                                          : 'bg-green-600/25 text-green-300 border border-green-500/40'
                                  }`}
                                >
                                  {isUnrec ? 'Unrecorded – manual' : r.status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-xs text-slate-400">
                                <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                                  {r.language}
                                </span>
                                “{r.transcript}”
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                );
              })()}
            </div>
          </div>
        </>
      ) : (
        /* Parts & Parameters Config Editor */
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-white">Part &amp; Parameter Configuration</h2>
              <p className="text-sm text-slate-400">Changes save to IndexedDB and apply instantly to Worker voice checks.</p>
            </div>
            <div className="flex items-center gap-2">
              {parts.some((p) => p.id === editingPart.id) && (
                <button
                  type="button"
                  onClick={() => onDeletePart(editingPart.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 px-4 py-2 text-sm font-bold text-red-300"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete Part
                </button>
              )}
              <button
                type="button"
                onClick={handleAddNewPart}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2 text-sm font-bold text-white"
              >
                <Plus className="h-4 w-4" />
                New Part
              </button>
              <button
                type="button"
                onClick={handleSavePartConfig}
                className="inline-flex items-center gap-1.5 rounded-xl bg-green-600 hover:bg-green-500 px-5 py-2 text-sm font-bold text-white"
              >
                <Save className="h-4 w-4" />
                {savedNotice ? 'Saved ✓' : 'Apply & Save'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">Part Code</label>
              <input
                type="text"
                value={editingPart.code}
                onChange={(e) => setEditingPart({ ...editingPart, code: e.target.value })}
                placeholder="e.g. BR-204"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-400 mb-1">Part Name</label>
              <input
                type="text"
                value={editingPart.name}
                onChange={(e) => setEditingPart({ ...editingPart, name: e.target.value })}
                placeholder="e.g. Brake Bracket"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">Parameters</h3>
              <button
                type="button"
                onClick={addParameter}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 border border-amber-500/50 px-3 py-1.5 text-xs font-bold text-amber-300"
              >
                <Plus className="h-3.5 w-3.5" /> Add Parameter
              </button>
            </div>

            {editingPart.parameters.map((p, idx) => (
              <div
                key={p.id}
                className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 md:grid-cols-7 items-end"
              >
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Name</label>
                  <input
                    type="text"
                    value={p.name}
                    onChange={(e) => updateParam(idx, { name: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Type</label>
                  <select
                    value={p.type}
                    onChange={(e) =>
                      updateParam(idx, { type: e.target.value as 'numeric' | 'passfail' })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                  >
                    <option value="numeric">Numeric</option>
                    <option value="passfail">Pass / Fail</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Nominal</label>
                  <input
                    type="number"
                    step="0.1"
                    disabled={p.type !== 'numeric'}
                    value={p.nominal ?? 0}
                    onChange={(e) => updateParam(idx, { nominal: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white disabled:opacity-40"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tolerance (±)</label>
                  <input
                    type="number"
                    step="0.05"
                    disabled={p.type !== 'numeric'}
                    value={p.tolerance ?? 0}
                    onChange={(e) => updateParam(idx, { tolerance: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white disabled:opacity-40"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Unit</label>
                  <input
                    type="text"
                    value={p.unit}
                    onChange={(e) => updateParam(idx, { unit: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Voice Aliases (comma)</label>
                  <input
                    type="text"
                    value={p.voiceAliases.join(', ')}
                    onChange={(e) =>
                      updateParam(idx, {
                        voiceAliases: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeParameter(idx)}
                    className="rounded-lg bg-red-600/20 hover:bg-red-600/40 p-2 text-red-400"
                    title="Remove parameter"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
