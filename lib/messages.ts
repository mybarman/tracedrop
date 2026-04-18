import type {
  DebuggerArtifacts,
  RecorderViewModel,
  ScreenshotRect,
  ScreenshotTarget,
  TargetTabSnapshot,
} from './types';

export interface BackgroundSessionUpdateMessage {
  type: 'session-update';
  viewModel: RecorderViewModel;
}

export interface ContentStartMessage {
  type: 'overlay-start';
}

export interface ContentStopMessage {
  type: 'overlay-stop';
  reason: string;
}

export interface ContentRequestStateMessage {
  type: 'overlay-request-state';
}

export interface ContentCaptureScreenshotMessage {
  type: 'overlay-capture-screenshot';
  rect: ScreenshotRect;
  target?: ScreenshotTarget;
}

export type ContentPortMessage =
  | ContentRequestStateMessage
  | ContentStartMessage
  | ContentStopMessage
  | ContentCaptureScreenshotMessage;

export interface ToggleOverlayMessage {
  type: 'toggle-overlay';
}

export interface OffscreenStartRecordingMessage {
  target: 'offscreen';
  type: 'offscreen-start-recording';
  streamId: string;
}

export interface OffscreenStopRecordingMessage {
  target: 'offscreen';
  type: 'offscreen-stop-recording';
}

export interface OffscreenBuildArchiveMessage {
  target: 'offscreen';
  type: 'offscreen-build-archive';
  bundleInput: {
    artifacts: DebuggerArtifacts;
    extensionVersion: string;
    recorderMimeType: string;
    startedAt: string;
    stopReason: string;
    stoppedAt: string;
    targetTab: TargetTabSnapshot;
  };
}

export interface OffscreenClearArchiveMessage {
  target: 'offscreen';
  type: 'offscreen-clear-archive';
}

export type OffscreenCommandMessage =
  | OffscreenStartRecordingMessage
  | OffscreenStopRecordingMessage
  | OffscreenBuildArchiveMessage
  | OffscreenClearArchiveMessage;

export interface OffscreenStartRecordingResponse {
  ok: true;
  mimeType: string;
}

export interface OffscreenStopRecordingResponse {
  mimeType: string;
  startedAt: string | null;
  stoppedAt: string;
}

export interface OffscreenBuildArchiveResponse {
  ok: true;
  archiveId: string;
}

export interface OffscreenClearArchiveResponse {
  ok: true;
}
