import { fixWebmDuration } from '@fix-webm-duration/fix';
import { putArchiveBlob } from '../../lib/archive-store';
import { buildBundle } from '../../lib/bundle';
import type { BundleInput } from '../../lib/bundle';
import type {
  OffscreenBuildArchiveResponse,
  OffscreenClearArchiveResponse,
  OffscreenCommandMessage,
  OffscreenStartRecordingResponse,
  OffscreenStopRecordingResponse,
} from '../../lib/messages';

const AUDIO_BITS_PER_SECOND = 64_000;
const VIDEO_BITS_PER_SECOND = 1_000_000;
const MAX_CAPTURE_WIDTH = 1280;
const MAX_CAPTURE_HEIGHT = 720;
const MAX_CAPTURE_FRAME_RATE = 12;

let mediaRecorder: MediaRecorder | null = null;
let mediaStopPromise: Promise<Blob> | null = null;
let mediaChunks: Blob[] = [];
let microphoneStream: MediaStream | null = null;
let recorderStream: MediaStream | null = null;
let tabStream: MediaStream | null = null;
let audioContext: AudioContext | null = null;
let mixedAudioTrack: MediaStreamTrack | null = null;
let recorderMimeType = 'video/webm';
let startedAt: string | null = null;
let startedAtMs: number | null = null;
let completedRecording: Blob | null = null;

chrome.runtime.onMessage.addListener((message: OffscreenCommandMessage, _sender, sendResponse) => {
  if (message.target !== 'offscreen') {
    return false;
  }

  void handleCommand(message)
    .then((response) => sendResponse(response))
    .catch((error: Error) => sendResponse({ error: error.message }));

  return true;
});

async function handleCommand(
  message: OffscreenCommandMessage,
): Promise<
  | OffscreenStartRecordingResponse
  | OffscreenStopRecordingResponse
  | OffscreenBuildArchiveResponse
  | OffscreenClearArchiveResponse
> {
  switch (message.type) {
    case 'offscreen-start-recording':
      await startRecording(message.streamId);
      return {
        ok: true,
        mimeType: recorderMimeType,
      };
    case 'offscreen-stop-recording':
      return stopRecording();
    case 'offscreen-build-archive':
      return {
        ok: true,
        archiveId: await buildArchive(message.bundleInput),
      };
    case 'offscreen-clear-archive':
      clearArchive();
      return { ok: true };
  }
}

async function startRecording(streamId: string): Promise<void> {
  await cleanupMedia();

  const tabConstraints = {
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId,
      },
    },
    video: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId,
      },
    },
  } as MediaStreamConstraints;

  tabStream = await navigator.mediaDevices.getUserMedia(tabConstraints);
  microphoneStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  if (!tabStream.getVideoTracks().length) {
    throw new Error('Tab capture did not include a video track.');
  }

  if (!microphoneStream.getAudioTracks().length) {
    throw new Error('Microphone access is required for TraceDrop recordings.');
  }

  await constrainVideoTrack(tabStream.getVideoTracks()[0]);

  mixedAudioTrack = await createMixedAudioTrack(tabStream, microphoneStream);
  recorderStream = new MediaStream([
    ...tabStream.getVideoTracks(),
    mixedAudioTrack,
  ]);

  mediaChunks = [];
  startedAtMs = Date.now();
  startedAt = new Date(startedAtMs).toISOString();
  completedRecording = null;
  recorderMimeType = pickRecorderMimeType();
  mediaRecorder = new MediaRecorder(
    recorderStream,
    createRecorderOptions(recorderMimeType),
  );
  mediaStopPromise = new Promise<Blob>((resolve, reject) => {
    mediaRecorder!.addEventListener(
      'stop',
      () => {
        resolve(
          new Blob(mediaChunks, {
            type: recorderMimeType,
          }),
        );
      },
      { once: true },
    );

    mediaRecorder!.addEventListener(
      'error',
      () => {
        reject(new Error('MediaRecorder reported an error.'));
      },
      { once: true },
    );
  });

  mediaRecorder.addEventListener('dataavailable', (event) => {
    if (!event.data || event.data.size === 0) {
      return;
    }

    mediaChunks.push(event.data);
  });

  mediaRecorder.start(1000);
}

async function stopRecording(): Promise<OffscreenStopRecordingResponse> {
  if (!mediaRecorder) {
    return {
      mimeType: recorderMimeType,
      startedAt,
      stoppedAt: new Date().toISOString(),
    };
  }

  const stopPromise = mediaStopPromise;

  if (mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }

  stopStream(recorderStream);
  stopStream(tabStream);
  stopStream(microphoneStream);
  mixedAudioTrack = null;
  recorderStream = null;
  tabStream = null;
  microphoneStream = null;

  if (audioContext) {
    await audioContext.close().catch(() => undefined);
    audioContext = null;
  }

  const stoppedAt = new Date().toISOString();
  const recording = stopPromise ? await stopPromise : null;
  mediaRecorder = null;
  mediaStopPromise = null;
  completedRecording = await finalizeRecording(recording, stoppedAt);

  return {
    mimeType: recorderMimeType,
    startedAt,
    stoppedAt,
  };
}

async function cleanupMedia(): Promise<void> {
  if (mediaRecorder?.state === 'recording') {
    mediaRecorder.stop();
  }

  stopStream(recorderStream);
  stopStream(tabStream);
  stopStream(microphoneStream);
  mixedAudioTrack = null;
  recorderStream = null;
  tabStream = null;
  microphoneStream = null;
  mediaRecorder = null;
  mediaStopPromise = null;
  mediaChunks = [];
  startedAt = null;
  startedAtMs = null;
  completedRecording = null;
  clearArchive();

  if (audioContext) {
    await audioContext.close().catch(() => undefined);
    audioContext = null;
  }
}

async function buildArchive(bundleInput: Omit<BundleInput, 'recordingData'>): Promise<string> {
  const zipBlob = await buildBundle({
    ...bundleInput,
    recordingData: completedRecording,
  });

  const archiveId = crypto.randomUUID();
  await putArchiveBlob(archiveId, zipBlob);
  return archiveId;
}

function clearArchive(): void {
  completedRecording = null;
}

async function createMixedAudioTrack(
  inputTabStream: MediaStream,
  inputMicrophoneStream: MediaStream,
): Promise<MediaStreamTrack> {
  if (!inputTabStream.getAudioTracks().length) {
    return inputMicrophoneStream.getAudioTracks()[0].clone();
  }

  audioContext = new AudioContext({
    latencyHint: 'interactive',
  });
  const destination = audioContext.createMediaStreamDestination();
  const microphoneSource = audioContext.createMediaStreamSource(inputMicrophoneStream);
  const microphoneGain = audioContext.createGain();
  microphoneGain.gain.value = 1;
  microphoneSource.connect(microphoneGain);
  microphoneGain.connect(destination);

  const tabAudioStream = new MediaStream(inputTabStream.getAudioTracks());
  const tabSource = audioContext.createMediaStreamSource(tabAudioStream);
  const tabGain = audioContext.createGain();
  tabGain.gain.value = 1;
  const monitorGain = audioContext.createGain();
  monitorGain.gain.value = 1;
  tabSource.connect(tabGain);
  tabGain.connect(destination);
  tabSource.connect(monitorGain);
  monitorGain.connect(audioContext.destination);

  if (audioContext.state === 'suspended') {
    await audioContext.resume().catch(() => undefined);
  }

  return destination.stream.getAudioTracks()[0];
}

async function finalizeRecording(recording: Blob | null, stoppedAt: string): Promise<Blob | null> {
  if (!recording) {
    return null;
  }

  if (!recorderMimeType.startsWith('video/webm')) {
    return recording;
  }

  const durationMs = Math.max(
    1,
    Date.parse(stoppedAt) - (startedAtMs ?? Date.parse(startedAt ?? stoppedAt)),
  );

  try {
    return await fixWebmDuration(recording, durationMs, { logger: false });
  } catch {
    return recording;
  }
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

function pickRecorderMimeType(): string {
  const supportedMimeTypes = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];

  return (
    supportedMimeTypes.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ??
    'video/webm'
  );
}

function createRecorderOptions(mimeType: string): MediaRecorderOptions {
  return {
    mimeType,
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
  };
}

async function constrainVideoTrack(track: MediaStreamTrack): Promise<void> {
  await track
    .applyConstraints({
      width: { max: MAX_CAPTURE_WIDTH },
      height: { max: MAX_CAPTURE_HEIGHT },
      frameRate: { ideal: MAX_CAPTURE_FRAME_RATE, max: MAX_CAPTURE_FRAME_RATE },
    })
    .catch(() => undefined);
}
