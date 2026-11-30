import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  CheckCircle2,
  AlertTriangle,
  XOctagon,
  Send,
  ChevronRight,
  RotateCcw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import type {
  LanguageCode,
  ParameterConfig,
  PartConfig,
  QCReading,
  SyncBadgeState,
  WorkerFlowState,
  WorkerProfile,
} from '../types';
import { LANGUAGES } from '../i18n';
import { parseVoiceInput } from '../voiceParser';
import {
  MicNoiseMonitor,
  playDueChime,
  playOutOfSpecBeep,
  playPassBeep,
  speakText,
  stopSpeaking,
} from '../audio';

interface WorkerViewProps {
  workers: WorkerProfile[];
  activeWorker: WorkerProfile;
  onSelectWorker: (workerId: string) => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  parts: PartConfig[];
  activePart: PartConfig | undefined;
  onSelectPart: (partId: string) => void;
  onSwitchToSupervisor: () => void;
  isOffline: boolean;
  onToggleOffline: (offline: boolean) => void;
  syncBadge: SyncBadgeState;
  onLogReading: (reading: Omit<QCReading, 'id' | 'synced'>) => Promise<void>;
  demoTriggerCount: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export const WorkerView: React.FC<WorkerViewProps> = ({
  workers,
  activeWorker,
  onSelectWorker,
  onChangeLanguage,
  parts,
  activePart,
  onSelectPart,
  onSwitchToSupervisor,
  isOffline,
  onToggleOffline,
  syncBadge,
  onLogReading,
  demoTriggerCount,
}) => {
  const lang = activeWorker.language;
  const t = LANGUAGES[lang];

  const [flowState, setFlowState] = useState<WorkerFlowState>('IDLE');
  const [selectedPartForSamples, setSelectedPartForSamples] = useState<PartConfig | null>(null);
  const [sampleCount, setSampleCount] = useState<number>(1);
  const [sampleIndex, setSampleIndex] = useState<number>(0);
  const [paramIndex, setParamIndex] = useState<number>(0);
  const [sessionId, setSessionId] = useState<string>(() => `sess-${Date.now()}`);
  const [sessionReadings, setSessionReadings] = useState<
    { sampleNum: number; param: ParameterConfig; value: number | 'PASS' | 'FAIL' | null; status: QCReading['status'] }[]
  >([]);

  const [isMicActive, setIsMicActive] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [simInput, setSimInput] = useState('');
  const [noiseLevel, setNoiseLevel] = useState(28);
  const [simulateHighNoise, setSimulateHighNoise] = useState(false);
  const [failureCount, setFailureCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const [pendingValue, setPendingValue] = useState<number | 'PASS' | 'FAIL' | null>(null);
  const [suggestedValue, setSuggestedValue] = useState<number | null>(null);
  const [pendingTranscript, setPendingTranscript] = useState('');
  const [pendingConfidence, setPendingConfidence] = useState(0.95);
  const [keypadValue, setKeypadValue] = useState('');
  const [isDemoRunning, setIsDemoRunning] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [readbackRemainingMs, setReadbackRemainingMs] = useState<number>(2000);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const noiseMonitorRef = useRef<MicNoiseMonitor | null>(null);
  const readbackTimerRef = useRef<number | null>(null);
  const readbackIntervalRef = useRef<number | null>(null);
  const demoAbortRef = useRef<boolean>(false);
  const micDesiredRef = useRef<boolean>(false);
  const isSpeakingRef = useRef<boolean>(false);
  const restartTimerRef = useRef<number | null>(null);
  const flowStateRef = useRef<WorkerFlowState>('IDLE');
  const currentParamRef = useRef<ParameterConfig | undefined>(undefined);
  const processTranscriptRef = useRef<(rawText: string, confidence?: number) => Promise<void>>(
    async () => {}
  );

  const currentParam: ParameterConfig | undefined = activePart?.parameters[paramIndex];
  useEffect(() => {
    flowStateRef.current = flowState;
  }, [flowState]);
  useEffect(() => {
    currentParamRef.current = currentParam;
  }, [currentParam]);
  const effectiveNoise = simulateHighNoise ? Math.max(noiseLevel, 86) : noiseLevel;
  const isNoisyEnvironment = effectiveNoise >= 75;

  const clearReadbackTimer = useCallback(() => {
    if (readbackTimerRef.current !== null) {
      window.clearTimeout(readbackTimerRef.current);
      readbackTimerRef.current = null;
    }
    if (readbackIntervalRef.current !== null) {
      window.clearInterval(readbackIntervalRef.current);
      readbackIntervalRef.current = null;
    }
  }, []);

  const stopRecognitionOnly = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        if (recognitionRef.current.abort) {
          recognitionRef.current.abort();
        } else {
          recognitionRef.current.stop();
        }
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsMicActive(false);
  }, []);

  const stopMic = useCallback(() => {
    micDesiredRef.current = false;
    stopRecognitionOnly();
    if (noiseMonitorRef.current) {
      noiseMonitorRef.current.stop();
      noiseMonitorRef.current = null;
    }
  }, [stopRecognitionOnly]);

  const beginListening = useCallback(() => {
    if (recognitionRef.current || isSpeakingRef.current) return;
    setMicError(null);

    const Win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = Win.SpeechRecognition || Win.webkitSpeechRecognition;

    if (!Rec) {
      setMicError('Browser SpeechRecognition unavailable — use Simulate speech box below.');
      setIsMicActive(false);
      return;
    }

    const rec = new Rec();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      if (!last) return;
      const transcript = last[0]?.transcript ?? '';
      const rawConf = last[0]?.confidence;
      const confidence = rawConf && rawConf > 0 ? rawConf : 0.9;
      setLiveTranscript(transcript);
      const trimmed = transcript.trim();
      if (!trimmed) return;

      if (last.isFinal) {
        processTranscriptRef.current(trimmed, confidence);
        return;
      }

      // In confirmation states, act immediately on interim yes/no/recheck/confirm so the 2s timer doesn't beat speech
      const fs = flowStateRef.current;
      if (fs === 'READBACK' || fs === 'OUT_OF_SPEC_CONFIRM' || fs === 'IMPLAUSIBLE_CONFIRM') {
        const mode =
          fs === 'READBACK'
            ? 'readback'
            : fs === 'OUT_OF_SPEC_CONFIRM'
              ? 'out_of_spec'
              : 'implausible';
        const quickParsed = parseVoiceInput(trimmed, currentParamRef.current, mode);
        if (quickParsed.kind === 'confirmation' || quickParsed.kind === 'command') {
          clearReadbackTimer();
          stopRecognitionOnly();
          processTranscriptRef.current(trimmed, confidence);
        }
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        micDesiredRef.current = false;
        setMicError('Microphone permission denied. Allow mic access in browser settings or use Simulate speech.');
        setIsMicActive(false);
      } else if (event.error === 'audio-capture') {
        micDesiredRef.current = false;
        setMicError('No microphone detected. Check your mic or use Simulate speech.');
        setIsMicActive(false);
      } else if (event.error === 'network') {
        micDesiredRef.current = false;
        setMicError('Web Speech API requires internet connection. Use Simulate speech offline.');
        setIsMicActive(false);
      }
    };

    rec.onend = () => {
      recognitionRef.current = null;
      setIsMicActive(false);
      if (micDesiredRef.current && !isSpeakingRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          beginListening();
        }, 180);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setIsMicActive(true);
      if (!noiseMonitorRef.current) {
        const monitor = new MicNoiseMonitor();
        noiseMonitorRef.current = monitor;
        monitor.start((lvl) => setNoiseLevel(lvl));
      }
    } catch {
      recognitionRef.current = null;
      setIsMicActive(false);
    }
  }, [lang]);

  const speakAndListen = useCallback(
    async (text: string) => {
      isSpeakingRef.current = true;
      stopRecognitionOnly();
      await speakText(text, lang);
      isSpeakingRef.current = false;
      if (micDesiredRef.current) {
        beginListening();
      }
    },
    [beginListening, lang, stopRecognitionOnly]
  );

  const startMic = useCallback(async () => {
    if (isMicActive) {
      stopMic();
      return;
    }
    micDesiredRef.current = true;
    beginListening();
  }, [beginListening, isMicActive, stopMic]);

  const startCheckSession = useCallback(
    async (partOverride?: PartConfig, skipMicAutoStart = false, totalSamplesOverride = sampleCount) => {
      clearReadbackTimer();
      stopRecognitionOnly();
      const targetPart = partOverride ?? activePart;
      if (!targetPart) return;
      const firstParam = targetPart.parameters[0];
      if (!firstParam) return;
      if (partOverride) {
        onSelectPart(partOverride.id);
      }
      const total = Math.max(1, totalSamplesOverride);
      setSampleCount(total);
      setSampleIndex(0);
      setSessionId(`sess-${Date.now()}`);
      setSessionReadings([]);
      setParamIndex(0);
      setFailureCount(0);
      setLiveTranscript('');
      setKeypadValue('');
      setMicError(null);
      setFlowState('LISTENING');

      micDesiredRef.current = !skipMicAutoStart;
      playDueChime();
      const prefix = total > 1 ? `Sample 1 of ${total}. ` : '';
      const prompt = `${prefix}${t.duePrompt(targetPart.code, firstParam.name)}`;
      setStatusMessage(prompt);
      await speakAndListen(prompt);
    },
    [activePart, clearReadbackTimer, onSelectPart, sampleCount, speakAndListen, stopRecognitionOnly, t]
  );

  const advanceOrFinish = useCallback(
    async (
      loggedEntry: { param: ParameterConfig; value: number | 'PASS' | 'FAIL' | null; status: QCReading['status'] }
    ) => {
      const updated = [...sessionReadings, { ...loggedEntry, sampleNum: sampleIndex + 1 }];
      setSessionReadings(updated);
      setFailureCount(0);
      setPendingValue(null);
      setSuggestedValue(null);
      setLiveTranscript('');
      setKeypadValue('');

      if (!activePart) return;

      const nextIdx = paramIndex + 1;
      if (nextIdx < activePart.parameters.length) {
        const nextParam = activePart.parameters[nextIdx];
        setParamIndex(nextIdx);
        setFlowState('LISTENING');
        const prompt = t.askParam(nextParam.name);
        setStatusMessage(prompt);
        await speakAndListen(prompt);
      } else if (sampleIndex + 1 < sampleCount) {
        const nextSample = sampleIndex + 1;
        const firstParam = activePart.parameters[0];
        setSampleIndex(nextSample);
        setParamIndex(0);
        setFlowState('LISTENING');
        const prompt = `Sample ${nextSample + 1} of ${sampleCount}. ${t.askParam(firstParam.name)}`;
        setStatusMessage(prompt);
        await speakAndListen(prompt);
      } else {
        stopMic();
        setFlowState('SUMMARY');
        const outCount = updated.filter(
          (r) => r.status === 'OUT_OF_SPEC' || r.status === 'UNRECORDED_MANUAL'
        ).length;
        const summaryMsg = t.summary(updated.length, outCount);
        setStatusMessage(summaryMsg);
        await speakText(summaryMsg, lang);
      }
    },
    [activePart, lang, paramIndex, sampleCount, sampleIndex, sessionReadings, speakAndListen, stopMic, t]
  );

  const commitReading = useCallback(
    async (
      param: ParameterConfig,
      value: number | 'PASS' | 'FAIL' | null,
      status: QCReading['status'],
      transcript: string,
      confidence: number
    ) => {
      if (!activePart) return;
      await onLogReading({
        timestamp: new Date().toISOString(),
        workerId: activeWorker.id,
        workerName: activeWorker.name,
        partId: activePart.id,
        partName: `${activePart.code} ${activePart.name}`,
        parameterId: param.id,
        parameterName: param.name,
        value,
        unit: param.unit,
        status,
        language: lang,
        transcript,
        confidence,
        sessionId,
        sampleNumber: sampleIndex + 1,
        totalSamples: sampleCount,
      });
      await advanceOrFinish({ param, value, status });
    },
    [activePart, activeWorker, advanceOrFinish, lang, onLogReading, sampleCount, sampleIndex, sessionId]
  );

  const validateAndProceed = useCallback(
    async (
      param: ParameterConfig,
      val: number | 'PASS' | 'FAIL',
      transcript: string,
      confidence: number
    ) => {
      clearReadbackTimer();
      let isOut = false;
      if (param.type === 'numeric' && typeof val === 'number') {
        const nom = param.nominal ?? 0;
        const tol = param.tolerance ?? 0;
        isOut = val < nom - tol || val > nom + tol;
      } else if (param.type === 'passfail') {
        isOut = val === 'FAIL';
      }

      if (!isOut) {
        setFlowState('FLASH_PASS');
        playPassBeep();
        setStatusMessage(`${param.name}: ${val} ${param.unit} ✓`);
        setTimeout(() => {
          commitReading(param, val, 'PASS', transcript, confidence);
        }, 750);
      } else {
        setPendingValue(val);
        setPendingTranscript(transcript);
        setPendingConfidence(confidence);
        setFlowState('OUT_OF_SPEC_CONFIRM');
        playOutOfSpecBeep();
        const nom = param.nominal ?? 0;
        const tol = param.tolerance ?? 0;
        const min = Math.round((nom - tol) * 1000) / 1000;
        const max = Math.round((nom + tol) * 1000) / 1000;
        const msg =
          param.type === 'numeric'
            ? t.outOfTolerance(param.name, String(val), min, max)
            : `${param.name} FAIL. Recheck or confirm?`;
        setStatusMessage(msg);
        await speakAndListen(msg);
      }
    },
    [clearReadbackTimer, commitReading, speakAndListen, t]
  );

  const handleNoisyOrFailedAttempt = useCallback(
    async (reasonTranscript: string, reason: 'noisy' | 'unknown' = 'noisy') => {
      if (!currentParam) return;
      const nextFailures = failureCount + 1;
      setFailureCount(nextFailures);
      const promptText = reason === 'unknown' ? t.didntGetYou : t.tooNoisy;

      if (nextFailures >= 4) {
        const msg = t.unrecordedFlagged(currentParam.name);
        setStatusMessage(msg);
        await speakText(msg, lang);
        await commitReading(
          currentParam,
          null,
          'UNRECORDED_MANUAL',
          reasonTranscript || 'Unrecorded after failed voice attempts',
          0.2
        );
        return;
      }

      // Give 2 voice retry attempts (1 & 2); on the 3rd failure show manual entry keypad
      if (nextFailures === 3) {
        setFlowState('NOISY_KEYPAD');
        setStatusMessage(t.manualEntryRequired);
        await speakText(t.manualEntryRequired, lang);
        return;
      }

      setStatusMessage(promptText);
      await speakAndListen(promptText);
    },
    [commitReading, currentParam, failureCount, lang, speakAndListen, t]
  );

  const processTranscript = useCallback(
    async (rawText: string, confidence = 0.95) => {
      if (!currentParam) return;
      const trimmed = rawText.trim();
      setLiveTranscript(trimmed);

      const mode =
        flowState === 'READBACK'
          ? 'readback'
          : flowState === 'OUT_OF_SPEC_CONFIRM'
            ? 'out_of_spec'
            : flowState === 'IMPLAUSIBLE_CONFIRM'
              ? 'implausible'
              : 'reading';

      const parsed = parseVoiceInput(trimmed, currentParam, mode);

      // Commands work in any active state
      if (parsed.kind === 'command') {
        clearReadbackTimer();
        if (parsed.command === 'repeat') {
          const msg = t.askParam(currentParam.name);
          setStatusMessage(msg);
          await speakText(msg, lang);
          return;
        }
        if (parsed.command === 'help') {
          setStatusMessage(t.helpText);
          await speakText(t.helpText, lang);
          return;
        }
        if (parsed.command === 'stop') {
          stopMic();
          stopSpeaking();
          setFlowState('IDLE');
          setStatusMessage('');
          return;
        }
        if (parsed.command === 'skip') {
          await commitReading(currentParam, null, 'SKIPPED', trimmed, confidence);
          return;
        }
        if (parsed.command === 'correct') {
          if (flowState === 'READBACK' || flowState === 'OUT_OF_SPEC_CONFIRM' || flowState === 'IMPLAUSIBLE_CONFIRM') {
            setFlowState('LISTENING');
            const msg = t.askParam(currentParam.name);
            setStatusMessage(msg);
            await speakText(msg, lang);
          } else if (paramIndex > 0) {
            setParamIndex((i) => Math.max(0, i - 1));
            setFlowState('LISTENING');
          }
          return;
        }
      }

      // Confirmation states
      if (flowState === 'READBACK' && pendingValue !== null) {
        if (parsed.kind === 'confirmation') {
          clearReadbackTimer();
          if (parsed.confirmation === 'yes' || parsed.confirmation === 'confirm') {
            await validateAndProceed(currentParam, pendingValue, pendingTranscript, pendingConfidence);
          } else if (parsed.confirmation === 'no') {
            setPendingValue(null);
            setFlowState('LISTENING');
            const msg = t.askParam(currentParam.name);
            setStatusMessage(msg);
            await speakAndListen(msg);
          }
          return;
        }
      }

      if (flowState === 'IMPLAUSIBLE_CONFIRM' && suggestedValue !== null) {
        if (parsed.kind === 'confirmation') {
          if (parsed.confirmation === 'yes' || parsed.confirmation === 'confirm') {
            setPendingValue(suggestedValue);
            setSuggestedValue(null);
            await validateAndProceed(currentParam, suggestedValue, trimmed, confidence);
          } else {
            setSuggestedValue(null);
            setFlowState('LISTENING');
            const msg = t.askParam(currentParam.name);
            setStatusMessage(msg);
            await speakText(msg, lang);
          }
          return;
        }
      }

      if (flowState === 'OUT_OF_SPEC_CONFIRM' && pendingValue !== null) {
        if (parsed.kind === 'confirmation') {
          if (parsed.confirmation === 'recheck' || parsed.confirmation === 'no') {
            setPendingValue(null);
            setFlowState('LISTENING');
            const msg = t.askParam(currentParam.name);
            setStatusMessage(msg);
            await speakText(msg, lang);
          } else {
            await commitReading(currentParam, pendingValue, 'OUT_OF_SPEC', pendingTranscript, pendingConfidence);
          }
          return;
        }
      }

      // Noise / low confidence check during listening:
      // Do not reject validly parsed readings just because speaker's voice raised mic RMS;
      // only reject on explicit simulated noise, low engine confidence, or empty input.
      if (confidence < 0.6 || simulateHighNoise || !trimmed) {
        await handleNoisyOrFailedAttempt(trimmed);
        return;
      }

      // Reading state
      const startSmoothReadbackTimer = (val: number | 'PASS' | 'FAIL') => {
        clearReadbackTimer();
        const durationMs = 2000;
        const startAt = performance.now();
        setReadbackRemainingMs(durationMs);

        readbackIntervalRef.current = window.setInterval(() => {
          const elapsed = performance.now() - startAt;
          const left = Math.max(0, durationMs - elapsed);
          setReadbackRemainingMs(left);
          if (left <= 0) {
            clearReadbackTimer();
            // Brief 120ms beat at 0.0s so user sees the countdown reach 0 before advancing
            readbackTimerRef.current = window.setTimeout(() => {
              validateAndProceed(currentParam, val, trimmed, confidence);
            }, 120);
          }
        }, 50);
      };

      if (parsed.kind === 'numeric' && parsed.numericValue !== undefined) {
        if (parsed.implausible && parsed.suggestedValue !== undefined) {
          setSuggestedValue(parsed.suggestedValue);
          setPendingTranscript(trimmed);
          setPendingConfidence(confidence);
          setFlowState('IMPLAUSIBLE_CONFIRM');
          const msg = t.didYouMean(parsed.suggestedValue);
          setStatusMessage(msg);
          await speakAndListen(msg);
          return;
        }

        if (parsed.implausible) {
          setSuggestedValue(parsed.numericValue);
          setPendingTranscript(trimmed);
          setPendingConfidence(confidence);
          setFlowState('IMPLAUSIBLE_CONFIRM');
          const msg = t.didYouMean(parsed.numericValue);
          setStatusMessage(msg);
          await speakAndListen(msg);
          return;
        }

        setPendingValue(parsed.numericValue);
        setPendingTranscript(trimmed);
        setPendingConfidence(confidence);
        setReadbackRemainingMs(2000);
        setFlowState('READBACK');
        const msg = t.readback(currentParam.name, `${parsed.numericValue}`);
        setStatusMessage(msg);
        await speakAndListen(msg);
        if (flowStateRef.current !== 'READBACK') return;

        startSmoothReadbackTimer(parsed.numericValue);
        return;
      }

      if (parsed.kind === 'passfail' && parsed.passFailValue) {
        setPendingValue(parsed.passFailValue);
        setPendingTranscript(trimmed);
        setPendingConfidence(confidence);
        setReadbackRemainingMs(2000);
        setFlowState('READBACK');
        const msg = t.readback(currentParam.name, parsed.passFailValue);
        setStatusMessage(msg);
        await speakAndListen(msg);
        if (flowStateRef.current !== 'READBACK') return;

        startSmoothReadbackTimer(parsed.passFailValue);
        return;
      }

      // Ignore lingering confirmation words ("no", "yes") if they leak into LISTENING right after a transition
      const strayConfirm = parseVoiceInput(trimmed, currentParam, 'readback');
      if (strayConfirm.kind === 'confirmation') {
        return;
      }

      // Unknown input counts as failed try and prompts "I didn't get you, please repeat."
      await handleNoisyOrFailedAttempt(trimmed, 'unknown');
    },
    [
      clearReadbackTimer,
      commitReading,
      currentParam,
      flowState,
      handleNoisyOrFailedAttempt,
      isNoisyEnvironment,
      lang,
      paramIndex,
      pendingConfidence,
      pendingTranscript,
      pendingValue,
      stopMic,
      suggestedValue,
      t,
      validateAndProceed,
    ]
  );

  // Keep latest processTranscript in a ref for Web Speech API callbacks
  useEffect(() => {
    processTranscriptRef.current = processTranscript;
  }, [processTranscript]);

  useEffect(() => {
    return () => {
      clearReadbackTimer();
      stopMic();
      stopSpeaking();
    };
  }, [clearReadbackTimer, stopMic]);

  // Scripted Hinglish Demo Mode:
  // 1) noise failure, 2) mixed Hinglish reading, 3) out-of-spec reading, 4) offline sync
  const runDemoMode = useCallback(async () => {
    demoAbortRef.current = false;
    setIsDemoRunning(true);
    onSelectWorker('w-ravi');
    onChangeLanguage('hi-IN');
    onToggleOffline(false);

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    await startCheckSession(undefined, true);
    await sleep(1100);
    if (demoAbortRef.current) return;

    // Step 1: Noise failure on Length
    setSimInput('... (machine noise)');
    await processTranscriptRef.current('', 0.35);
    await sleep(1300);
    if (demoAbortRef.current) return;

    // Step 2: Mixed Hinglish reading "Length forty five point rendu" -> 45.2
    setSimInput('Length forty five point rendu');
    await processTranscriptRef.current('Length forty five point rendu', 0.94);
    await sleep(3200);
    if (demoAbortRef.current) return;

    // Step 3: Out-of-spec reading on Hole Dia -> 12.3
    setSimInput('barah dashamlav teen');
    await processTranscriptRef.current('barah dashamlav teen', 0.91);
    await sleep(1600);
    if (demoAbortRef.current) return;

    // Confirm out-of-spec
    setSimInput('confirm');
    await processTranscriptRef.current('confirm', 0.95);
    await sleep(1000);
    if (demoAbortRef.current) return;

    // Step 4: Go offline before Surface, log PASS while offline, then reconnect for 3s sync
    onToggleOffline(true);
    await sleep(600);
    setSimInput('surface theek hai');
    await processTranscriptRef.current('surface theek hai', 0.96);
    await sleep(3000);
    if (demoAbortRef.current) return;

    // Reconnect online -> triggers 3s simulated sync
    onToggleOffline(false);
    setSimInput('');
    setIsDemoRunning(false);
  }, [onChangeLanguage, onSelectWorker, onToggleOffline, startCheckSession]);

  useEffect(() => {
    if (demoTriggerCount > 0) {
      runDemoMode();
    }
  }, [demoTriggerCount, runDemoMode]);

  const handleSimulatedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!simInput.trim()) return;
    const text = simInput.trim();
    setSimInput('');
    processTranscript(text, isNoisyEnvironment ? 0.42 : 0.95);
  };

  const bgClass =
    flowState === 'FLASH_PASS'
      ? 'bg-green-950 animate-green-flash'
      : flowState === 'OUT_OF_SPEC_CONFIRM'
        ? 'bg-red-950'
        : 'bg-slate-900';

  return (
    <div className="mx-auto flex w-full max-w-md flex-col justify-between rounded-3xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden min-h-[calc(100vh-5.5rem)]">
      {/* Status Bar: Language, Online/Sync, Noise */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-4 py-3">
        <div className="flex items-center gap-2">
          <select
            aria-label="Worker"
            value={activeWorker.id}
            onChange={(e) => onSelectWorker(e.target.value)}
            className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-lg font-bold text-white"
          >
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.machine})
              </option>
            ))}
          </select>

          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
            className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-lg font-bold text-amber-400"
          >
            {(Object.keys(LANGUAGES) as LanguageCode[]).map((code) => (
              <option key={code} value={code}>
                {LANGUAGES[code].shortLabel} · {LANGUAGES[code].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Portrait Body */}
      <div className={`flex flex-1 flex-col justify-between p-5 transition-colors duration-300 ${bgClass}`}>
        {/* Part Header */}
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <div>
            <div className="text-base font-semibold uppercase tracking-wider text-slate-400">
              {activePart ? `${activePart.code} · ${activePart.name}` : 'No Part Selected'}
              {flowState !== 'IDLE' && flowState !== 'SELECT_SAMPLES' && flowState !== 'SUMMARY' && sampleCount > 1 && (
                <span className="ml-2 rounded-md bg-amber-500/20 px-2 py-0.5 text-amber-300">
                  Sample {sampleIndex + 1}/{sampleCount}
                </span>
              )}
            </div>
            {flowState !== 'IDLE' && flowState !== 'SELECT_SAMPLES' && flowState !== 'SUMMARY' && activePart && currentParam && (
              <div className="text-2xl font-extrabold text-white mt-0.5">
                {paramIndex + 1}/{activePart.parameters.length}: {currentParam.name}
                {currentParam.type === 'numeric' && (
                  <span className="ml-2 text-xl font-semibold text-amber-400">
                    ({currentParam.nominal} ±{currentParam.tolerance} {currentParam.unit})
                  </span>
                )}
              </div>
            )}
          </div>
          {isDemoRunning && (
            <span className="rounded-lg bg-amber-500 px-3 py-1 text-base font-extrabold text-slate-950">
              DEMO
            </span>
          )}
        </div>

        {/* Center Interactive Stage */}
        <div className="my-4 flex flex-1 flex-col items-center justify-center text-center gap-5">
          {flowState === 'IDLE' && (
            <div className="w-full space-y-4">
              <div className="flex items-center justify-center gap-2 text-2xl font-extrabold text-amber-400">
                <Wrench className="h-7 w-7" />
                <span>{t.selectPartLabel}</span>
              </div>
              {parts.length === 0 ? (
                <div className="space-y-4 rounded-2xl border border-slate-700 bg-slate-800/60 p-6">
                  <div className="text-2xl font-bold text-slate-200">
                    No parts configured yet.
                  </div>
                  <div className="text-xl text-slate-400">
                    Add a part and its parameters in the Supervisor tab first.
                  </div>
                  <button
                    type="button"
                    onClick={onSwitchToSupervisor}
                    className="min-h-[64px] w-full rounded-2xl bg-amber-500 hover:bg-amber-400 px-6 text-2xl font-extrabold text-slate-950"
                  >
                    Open Supervisor Config
                  </button>
                </div>
              ) : (
                <div className="flex w-full flex-col gap-3">
                  {parts.map((part) => (
                    <button
                      key={part.id}
                      type="button"
                      onClick={() => {
                        onSelectPart(part.id);
                        setSelectedPartForSamples(part);
                        setSampleCount(1);
                        setFlowState('SELECT_SAMPLES');
                      }}
                      className={`min-h-[84px] w-full rounded-2xl border-2 px-5 py-4 text-left transition active:scale-[0.99] flex items-center justify-between gap-3 ${
                        activePart && part.id === activePart.id
                          ? 'border-amber-500 bg-slate-800 hover:bg-slate-700'
                          : 'border-slate-700 bg-slate-800/70 hover:bg-slate-800'
                      }`}
                    >
                      <div>
                        <div className="text-2xl font-black text-white">
                          {part.code} · {part.name}
                        </div>
                        <div className="mt-1 text-lg font-semibold text-slate-300">
                          {part.parameters.map((p) => p.name).join(' · ')}
                        </div>
                      </div>
                      <ChevronRight className="h-8 w-8 shrink-0 text-amber-400" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {flowState === 'SELECT_SAMPLES' && (selectedPartForSamples || activePart) && (
            <div className="w-full space-y-5">
              {(() => {
                const chosenPart = selectedPartForSamples || activePart!;
                return (
                  <>
                    <div className="text-2xl font-extrabold text-amber-400">
                      How many samples to check?
                    </div>
                    <div className="text-xl font-semibold text-slate-300">
                      {chosenPart.code} · {chosenPart.name}
                    </div>

                    {/* Quick Preset Sample Counts */}
                    <div className="grid grid-cols-5 gap-2">
                      {[1, 2, 3, 5, 10].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setSampleCount(num)}
                          className={`min-h-[64px] rounded-2xl border-2 text-2xl font-black transition ${
                            sampleCount === num
                              ? 'border-amber-400 bg-amber-500 text-slate-950'
                              : 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700'
                          }`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>

                    {/* Fine +/- Stepper */}
                    <div className="flex items-center justify-center gap-4">
                      <button
                        type="button"
                        onClick={() => setSampleCount((c) => Math.max(1, c - 1))}
                        className="min-h-[64px] min-w-[64px] rounded-2xl border border-slate-600 bg-slate-800 hover:bg-slate-700 text-3xl font-black text-white"
                      >
                        −
                      </button>
                      <div className="min-w-[120px] text-4xl font-black text-white tabular-nums">
                        {sampleCount} {sampleCount === 1 ? 'part' : 'parts'}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSampleCount((c) => Math.min(50, c + 1))}
                        className="min-h-[64px] min-w-[64px] rounded-2xl border border-slate-600 bg-slate-800 hover:bg-slate-700 text-3xl font-black text-white"
                      >
                        +
                      </button>
                    </div>

                    <div className="flex flex-col gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => startCheckSession(chosenPart, false, sampleCount)}
                        className="min-h-[64px] w-full rounded-2xl bg-green-600 hover:bg-green-500 px-6 text-2xl font-extrabold text-white shadow-lg"
                      >
                        Start Checking ({sampleCount} {sampleCount === 1 ? 'Sample' : 'Samples'})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFlowState('IDLE')}
                        className="min-h-[64px] w-full rounded-2xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-6 text-2xl font-bold text-slate-300"
                      >
                        Back
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          )}

          {flowState === 'LISTENING' && (
            <>
              <button
                type="button"
                onClick={startMic}
                className={`min-h-[96px] min-w-[96px] rounded-full flex items-center justify-center transition ${
                  isMicActive
                    ? 'bg-amber-500 text-slate-950 animate-mic-pulse'
                    : 'bg-slate-800 border-4 border-amber-500 text-amber-400 animate-mic-pulse'
                }`}
                aria-label="Toggle microphone"
              >
                {isMicActive ? <Mic className="h-12 w-12" /> : <MicOff className="h-12 w-12" />}
              </button>

              <div className="text-2xl font-bold text-amber-300">
                {isMicActive ? t.listeningLabel : 'Tap mic to speak'}
              </div>

              {micError && (
                <div className="w-full rounded-xl border border-red-500/60 bg-red-950/70 px-4 py-2.5 text-lg font-semibold text-red-200">
                  {micError}
                </div>
              )}

              {/* Noise Meter */}
              <div className="w-full max-w-xs">
                <div className="flex justify-between text-base font-semibold text-slate-400 mb-1">
                  <span>Floor Noise</span>
                  <span className={isNoisyEnvironment ? 'text-red-400 font-bold' : 'text-green-400'}>
                    {effectiveNoise}%
                  </span>
                </div>
                <div className="h-4 w-full rounded-full bg-slate-800 overflow-hidden border border-slate-700">
                  <div
                    className={`h-full transition-all duration-150 ${
                      isNoisyEnvironment ? 'bg-red-600' : effectiveNoise > 50 ? 'bg-amber-500' : 'bg-green-600'
                    }`}
                    style={{ width: `${effectiveNoise}%` }}
                  />
                </div>
              </div>

              {/* Live Transcript & Prompt */}
              <div className="w-full rounded-2xl border border-slate-700 bg-slate-950/70 p-4">
                <div className="flex items-center justify-center gap-2 text-xl text-slate-300 font-semibold">
                  <Volume2 className="h-6 w-6 text-amber-400 shrink-0" />
                  <span>{statusMessage}</span>
                </div>
                {liveTranscript && (
                  <div className="mt-2 text-2xl font-bold text-white break-words">
                    “{liveTranscript}”
                  </div>
                )}
                {failureCount > 0 && (
                  <div className="mt-2 text-lg font-bold text-amber-400">
                    Attempt {Math.min(failureCount, 2)}/2
                  </div>
                )}
              </div>
            </>
          )}

          {flowState === 'READBACK' && (
            <>
              <div className="text-2xl font-bold text-slate-300">{currentParam?.name}</div>
              <div className="text-6xl font-black text-white tracking-tight">
                {pendingValue} {currentParam?.unit}
              </div>
              <div className="text-2xl font-semibold text-amber-300">{statusMessage}</div>
              <div className="w-full max-w-xs space-y-1.5">
                <div className="text-xl font-bold text-slate-300 tabular-nums">
                  Auto-confirming in {(readbackRemainingMs / 1000).toFixed(1)}s…
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${(readbackRemainingMs / 2000) * 100}%` }}
                  />
                </div>
              </div>
              <div className="grid w-full grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => processTranscript('yes', 1)}
                  className="min-h-[64px] rounded-2xl bg-green-600 hover:bg-green-500 text-2xl font-extrabold text-white"
                >
                  {t.yesLabel}
                </button>
                <button
                  type="button"
                  onClick={() => processTranscript('no', 1)}
                  className="min-h-[64px] rounded-2xl bg-red-600 hover:bg-red-500 text-2xl font-extrabold text-white"
                >
                  {t.noLabel}
                </button>
              </div>
            </>
          )}

          {flowState === 'IMPLAUSIBLE_CONFIRM' && suggestedValue !== null && (
            <>
              <AlertTriangle className="h-16 w-16 text-amber-400" />
              <div className="text-2xl font-bold text-amber-300">{statusMessage}</div>
              <div className="text-6xl font-black text-white">
                {suggestedValue} {currentParam?.unit}
              </div>
              <div className="grid w-full grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => processTranscript('yes', 1)}
                  className="min-h-[64px] rounded-2xl bg-green-600 hover:bg-green-500 text-2xl font-extrabold text-white"
                >
                  Yes, {suggestedValue}
                </button>
                <button
                  type="button"
                  onClick={() => processTranscript('no', 1)}
                  className="min-h-[64px] rounded-2xl bg-slate-700 hover:bg-slate-600 text-2xl font-extrabold text-white"
                >
                  Re-enter
                </button>
              </div>
            </>
          )}

          {flowState === 'OUT_OF_SPEC_CONFIRM' && (
            <>
              <XOctagon className="h-16 w-16 text-white" />
              <div className="text-5xl font-black text-white">
                {pendingValue} {currentParam?.unit}
              </div>
              <div className="rounded-2xl bg-red-900/80 border border-red-400/50 p-4 text-2xl font-bold text-white">
                {statusMessage}
              </div>
              <div className="grid w-full grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => processTranscript('recheck', 1)}
                  className="min-h-[64px] rounded-2xl bg-amber-500 hover:bg-amber-400 text-2xl font-extrabold text-slate-950"
                >
                  {t.recheckLabel}
                </button>
                <button
                  type="button"
                  onClick={() => processTranscript('confirm', 1)}
                  className="min-h-[64px] rounded-2xl bg-slate-950 hover:bg-slate-800 border-2 border-white text-2xl font-extrabold text-white"
                >
                  {t.confirmLabel}
                </button>
              </div>
            </>
          )}

          {flowState === 'FLASH_PASS' && (
            <>
              <CheckCircle2 className="h-24 w-24 text-green-400" />
              <div className="text-3xl font-black text-green-300">{statusMessage}</div>
            </>
          )}

          {flowState === 'NOISY_KEYPAD' && currentParam && (
            <div className="w-full space-y-4">
              <div className="flex items-center justify-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-1.5 text-xl font-extrabold text-white">
                  <ShieldAlert className="h-5 w-5" /> Noisy
                </span>
                <span className="text-2xl font-bold text-amber-300">Manual Entry</span>
              </div>

              {currentParam.type === 'passfail' ? (
                <div className="grid grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => validateAndProceed(currentParam, 'PASS', 'keypad: PASS', 1)}
                    className="min-h-[80px] rounded-2xl bg-green-600 hover:bg-green-500 text-3xl font-black text-white"
                  >
                    PASS
                  </button>
                  <button
                    type="button"
                    onClick={() => validateAndProceed(currentParam, 'FAIL', 'keypad: FAIL', 1)}
                    className="min-h-[80px] rounded-2xl bg-red-600 hover:bg-red-500 text-3xl font-black text-white"
                  >
                    FAIL
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="min-h-[64px] rounded-2xl bg-slate-950 border border-slate-700 flex items-center justify-center text-4xl font-black text-white">
                    {keypadValue || '0.0'} <span className="ml-2 text-2xl text-slate-400">{currentParam.unit}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (key === '⌫') {
                            setKeypadValue((v) => v.slice(0, -1));
                          } else {
                            setKeypadValue((v) => (v + key).slice(0, 8));
                          }
                        }}
                        className="min-h-[64px] rounded-xl bg-slate-800 hover:bg-slate-700 text-3xl font-bold text-white"
                      >
                        {key}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        handleNoisyOrFailedAttempt('manual failed')
                      }
                      className="min-h-[64px] rounded-2xl bg-slate-700 text-2xl font-bold text-slate-200"
                    >
                      Skip / Flag
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const num = parseFloat(keypadValue);
                        if (!Number.isNaN(num)) {
                          validateAndProceed(currentParam, num, `keypad: ${num}`, 1);
                        }
                      }}
                      className="min-h-[64px] rounded-2xl bg-green-600 hover:bg-green-500 text-2xl font-extrabold text-white"
                    >
                      Submit
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {flowState === 'SUMMARY' && (
            <div className="w-full space-y-4">
              <CheckCircle2 className="mx-auto h-16 w-16 text-green-400" />
              <div className="text-2xl font-extrabold text-white">{statusMessage}</div>
              <div className="space-y-2 text-left max-h-72 overflow-y-auto pr-1">
                {sessionReadings.map((item, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between rounded-xl px-4 py-3 text-xl font-bold ${
                      item.status === 'PASS'
                        ? 'bg-green-600/20 border border-green-500/40 text-green-200'
                        : item.status === 'OUT_OF_SPEC'
                          ? 'bg-red-600/30 border border-red-500/60 text-red-200'
                          : 'bg-amber-500/20 border border-amber-500/50 text-amber-200'
                    }`}
                  >
                    <span>
                      {sampleCount > 1 ? `S${item.sampleNum} · ` : ''}
                      {item.param.name}
                    </span>
                    <span>
                      {item.value !== null ? `${item.value} ${item.param.unit}` : item.status}
                    </span>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setFlowState('IDLE');
                  setStatusMessage('');
                }}
                className="min-h-[64px] w-full rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-2xl font-bold text-white flex items-center justify-center gap-2"
              >
                <RotateCcw className="h-6 w-6" />
                {t.doneLabel}
              </button>
            </div>
          )}
        </div>

        {/* Simulate Speech Box (works without a mic) */}
        {flowState !== 'IDLE' && flowState !== 'SELECT_SAMPLES' && flowState !== 'SUMMARY' && (
          <form onSubmit={handleSimulatedSubmit} className="mt-2 space-y-2 border-t border-slate-800 pt-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={simInput}
                onChange={(e) => setSimInput(e.target.value)}
                placeholder="Simulate speech (e.g. 45.2, forty five point rendu, theek)..."
                className="min-h-[64px] flex-1 rounded-2xl border border-slate-700 bg-slate-950 px-4 text-xl text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[64px] min-w-[64px] rounded-2xl bg-amber-500 hover:bg-amber-400 px-5 text-2xl font-extrabold text-slate-950 flex items-center justify-center"
                aria-label="Send simulated speech"
              >
                <Send className="h-6 w-6" />
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Bottom Hint Strip */}
      <div className="border-t border-slate-800 bg-slate-950 px-4 py-3 text-center text-xl font-bold text-amber-400">
        {t.hintStrip}
      </div>
    </div>
  );
};
