"use client";

import { useCallback, useRef, useState } from "react";
import { MAX_VOICE_NOTE_SECONDS, VOICE_WAVEFORM_SAMPLE_COUNT } from "@/lib/chat-types";

export type RecorderStatus = "idle" | "recording" | "stopped" | "error";

export interface VoiceRecording {
  blob: Blob;
  mimeType: string;
  durationSeconds: number;
  waveform: number[];
}

interface UseVoiceRecorderResult {
  status: RecorderStatus;
  elapsedSeconds: number;
  liveLevel: number; // 0-1, current input level for a "listening" pulse while recording
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<VoiceRecording | null>;
  cancelRecording: () => void;
}

/**
 * Opus is the standard codec MediaRecorder produces for webm/ogg audio
 * — there's no separate "compress to Opus" step needed; recording
 * with the right mimeType IS recording as Opus, at a bitrate already
 * far leaner than uncompressed PCM.
 */
function pickSupportedMimeType(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"];
  for (const candidate of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return "audio/webm";
}

export function useVoiceRecorder(): UseVoiceRecorderResult {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const peakSamplesRef = useRef<number[]>([]);

  function teardown() {
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    animationFrameRef.current = null;
    elapsedTimerRef.current = null;

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    void audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    analyserRef.current = null;
  }

  function downsampleWaveform(samples: number[]): number[] {
    if (samples.length === 0) return new Array(VOICE_WAVEFORM_SAMPLE_COUNT).fill(0);

    const bucketSize = Math.max(1, Math.floor(samples.length / VOICE_WAVEFORM_SAMPLE_COUNT));
    const peaks: number[] = [];
    for (let i = 0; i < VOICE_WAVEFORM_SAMPLE_COUNT; i++) {
      const bucket = samples.slice(i * bucketSize, (i + 1) * bucketSize);
      const max = bucket.length > 0 ? Math.max(...bucket) : 0;
      peaks.push(Math.min(1, max * 3)); // slight boost — raw RMS reads quiet
    }
    return peaks;
  }

  const stopRecordingRef = useRef<() => Promise<VoiceRecording | null>>(async () => null);

  const startRecording = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    chunksRef.current = [];
    peakSamplesRef.current = [];

    const audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    audioContextRef.current = audioContext;
    analyserRef.current = analyser;

    const mimeType = pickSupportedMimeType();
    const recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    mediaRecorderRef.current = recorder;
    recorder.start();

    startTimeRef.current = Date.now();
    setElapsedSeconds(0);
    setStatus("recording");

    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    function sampleLevel() {
      analyser.getByteTimeDomainData(dataArray);
      // RMS of the time-domain signal — a stable "how loud right now"
      // reading, used both for the live pulse and the recorded peaks.
      let sumSquares = 0;
      for (const value of dataArray) {
        const normalized = (value - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const rms = Math.sqrt(sumSquares / dataArray.length);
      setLiveLevel(Math.min(1, rms * 4));
      peakSamplesRef.current.push(rms);
      animationFrameRef.current = requestAnimationFrame(sampleLevel);
    }
    sampleLevel();

    elapsedTimerRef.current = setInterval(() => {
      const seconds = (Date.now() - startTimeRef.current) / 1000;
      setElapsedSeconds(seconds);
      if (seconds >= MAX_VOICE_NOTE_SECONDS) {
        void stopRecordingRef.current();
      }
    }, 200);
  }, []);

  const stopRecording = useCallback(async (): Promise<VoiceRecording | null> => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      teardown();
      setStatus("idle");
      return null;
    }

    const durationSeconds = (Date.now() - startTimeRef.current) / 1000;
    const waveform = downsampleWaveform(peakSamplesRef.current);
    const mimeType = recorder.mimeType;

    const recording = await new Promise<VoiceRecording | null>((resolve) => {
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        resolve(blob.size > 0 ? { blob, mimeType, durationSeconds, waveform } : null);
      };
      recorder.stop();
    });

    teardown();
    setStatus("stopped");
    return recording;
  }, []);

  stopRecordingRef.current = stopRecording;

  const cancelRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    teardown();
    setStatus("idle");
    setElapsedSeconds(0);
  }, []);

  return { status, elapsedSeconds, liveLevel, startRecording, stopRecording, cancelRecording };
}
