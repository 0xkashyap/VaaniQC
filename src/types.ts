export type LanguageCode = 'hi-IN' | 'ta-IN' | 'te-IN' | 'en-IN';

export type ParameterType = 'numeric' | 'passfail';

export interface ParameterConfig {
  id: string;
  name: string;
  type: ParameterType;
  nominal?: number;
  tolerance?: number;
  unit: string;
  voiceAliases: string[];
}

export interface PartConfig {
  id: string;
  code: string;
  name: string;
  frequencyMinutes: number;
  frequencyUnits: number;
  parameters: ParameterConfig[];
}

export interface WorkerProfile {
  id: string;
  name: string;
  role: string;
  machine: string;
  language: LanguageCode;
}

export type ReadingStatus = 'PASS' | 'OUT_OF_SPEC' | 'UNRECORDED_MANUAL' | 'SKIPPED';

export interface QCReading {
  id: string;
  timestamp: string;
  workerId: string;
  workerName: string;
  partId: string;
  partName: string;
  parameterId: string;
  parameterName: string;
  value: number | 'PASS' | 'FAIL' | null;
  unit: string;
  status: ReadingStatus;
  language: LanguageCode;
  transcript: string;
  confidence: number;
  synced: boolean;
  sessionId: string;
  sampleNumber?: number;
  totalSamples?: number;
}

export type WorkerFlowState =
  | 'IDLE'
  | 'SELECT_SAMPLES'
  | 'LISTENING'
  | 'READBACK'
  | 'IMPLAUSIBLE_CONFIRM'
  | 'OUT_OF_SPEC_CONFIRM'
  | 'FLASH_PASS'
  | 'NOISY_KEYPAD'
  | 'SUMMARY';

export type AppMode = 'worker' | 'supervisor';

export type SyncBadgeState =
  | { status: 'online'; queuedCount: number }
  | { status: 'offline'; queuedCount: number }
  | { status: 'syncing'; queuedCount: number }
  | { status: 'synced'; queuedCount: 0 };
