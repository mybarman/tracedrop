export type RecorderState =
  | 'idle'
  | 'preparing'
  | 'recording'
  | 'finalizing'
  | 'downloaded'
  | 'error';

export type RecorderErrorCode =
  | 'debugger_attach_failed'
  | 'mic_denied'
  | 'tab_capture_failed'
  | 'recording_failed'
  | 'zip_failed';

export interface TargetTabSnapshot {
  tabId: number;
  title: string;
  url: string;
}

export interface ConsoleEvent {
  timestamp: string;
  level: string;
  args: unknown[];
  stack?: string;
  source: 'Runtime.consoleAPICalled' | 'Log.entryAdded';
}

export interface RuntimeErrorEvent {
  timestamp: string;
  message: string;
  stack?: string;
  url?: string;
  line?: number;
  column?: number;
  source: 'Runtime.exceptionThrown' | 'Log.entryAdded' | 'chrome.debugger.onDetach';
}

export interface NetworkTimingSummary {
  totalMs?: number;
  requestTime?: number;
  receiveHeadersEnd?: number;
}

export interface NetworkSizeSummary {
  requestBodyBytes?: number;
  responseBodyBytes?: number;
  transferSize?: number;
}

export interface NetworkEvent {
  requestId: string;
  phase: 'completed' | 'failed' | 'redirected';
  timestamp: string;
  method: string;
  url: string;
  status?: number;
  mimeType?: string;
  resourceType?: string;
  initiator?: string;
  timing?: NetworkTimingSummary;
  sizes?: NetworkSizeSummary;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestPreview?: string;
  responsePreview?: string;
  errorText?: string;
  redactions: string[];
}

export interface NavigationEvent {
  timestamp: string;
  kind: 'frameNavigated' | 'lifecycle' | 'domContentLoaded' | 'loadEventFired';
  url?: string;
  title?: string;
  lifecycle?: string;
}

export interface ScreenshotRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ScreenshotTarget {
  ariaLabel?: string;
  role?: string;
  tagName: string;
  text?: string;
}

export interface ScreenshotArtifact {
  capturedAt: string;
  dataBase64: string;
  fileName: string;
  format: 'png';
  id: string;
  rect: ScreenshotRect;
  target?: ScreenshotTarget;
  trigger: 'element-outline-click';
}

export interface DebuggerArtifacts {
  consoleEvents: ConsoleEvent[];
  runtimeErrors: RuntimeErrorEvent[];
  networkEvents: NetworkEvent[];
  navigationEvents: NavigationEvent[];
  screenshots: ScreenshotArtifact[];
}

export interface RecorderViewModel {
  state: RecorderState;
  targetTab: TargetTabSnapshot | null;
  elapsedMs: number;
  warningMessage?: string;
  errorCode?: RecorderErrorCode;
  errorMessage?: string;
  downloadedFileName?: string;
}
