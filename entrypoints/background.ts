import { browser } from 'wxt/browser';
import { deleteArchiveBlob, getArchiveBlob } from '../lib/archive-store';
import { getMediaStreamId } from '../lib/chrome-promises';
import { DebuggerCapture } from '../lib/debugger-capture';
import { buildArchiveName } from '../lib/format';
import type {
  BackgroundSessionUpdateMessage,
  ContentPortMessage,
  OffscreenBuildArchiveResponse,
  OffscreenStartRecordingResponse,
  OffscreenStopRecordingResponse,
  ToggleOverlayMessage,
} from '../lib/messages';
import type {
  RecorderErrorCode,
  RecorderViewModel,
  TargetTabSnapshot,
} from '../lib/types';

const EIGHT_MINUTES_MS = 8 * 60 * 1000;
const TEN_MINUTES_MS = 10 * 60 * 1000;

let overlayPorts = new Map<number, chrome.runtime.Port>();
let activeSession: ActiveSession | null = null;
let offscreenCleanupTimer: ReturnType<typeof setTimeout> | null = null;

export default defineBackground({
  type: 'module',
  main() {
    browser.action.onClicked.addListener(async (tab) => {
      if (!tab?.id) {
        return;
      }

      const toggleMessage: ToggleOverlayMessage = { type: 'toggle-overlay' };
      try {
        await browser.tabs.sendMessage(tab.id, toggleMessage);
      } catch (_error) {
        // Ignore unsupported pages like chrome:// URLs.
      }
    });

    browser.runtime.onConnect.addListener((port) => {
      if (port.name !== 'trace-drop-overlay' || !port.sender?.tab?.id) {
        return;
      }

      const tabId = port.sender.tab.id;
      overlayPorts.set(tabId, port);

      port.onMessage.addListener((message: ContentPortMessage) => {
        void handleOverlayMessage(tabId, port, message);
      });

      port.onDisconnect.addListener(() => {
        if (overlayPorts.get(tabId) === port) {
          overlayPorts.delete(tabId);
        }
      });
    });

    browser.tabs.onRemoved.addListener((tabId) => {
      if (activeSession?.targetTab.tabId === tabId) {
        void activeSession.stop('target-tab-closed');
      }
    });
  },
});

async function handleOverlayMessage(
  tabId: number,
  port: chrome.runtime.Port,
  message: ContentPortMessage,
): Promise<void> {
  if (message.type === 'overlay-request-state') {
    if (activeSession?.targetTab.tabId === tabId) {
      activeSession.emit();
      return;
    }

    const targetTab = await resolveTargetTab(tabId);
    sendUpdate(port, createIdleViewModel(targetTab));
    return;
  }

  if (message.type === 'overlay-start') {
    if (
      activeSession &&
      activeSession.targetTab.tabId !== tabId &&
      ['preparing', 'recording', 'finalizing'].includes(activeSession.viewModel.state)
    ) {
      sendUpdate(
        port,
        createErrorViewModel(
          await resolveTargetTab(tabId),
          'recording_failed',
          'TraceDrop supports one active recording at a time.',
        ),
      );
      return;
    }

    if (!activeSession || activeSession.targetTab.tabId !== tabId) {
      activeSession = new ActiveSession(await resolveTargetTab(tabId));
    }

    await activeSession.start();
    return;
  }

  if (
    message.type === 'overlay-capture-screenshot' &&
    activeSession?.targetTab.tabId === tabId
  ) {
    void activeSession.captureHighlightedElementScreenshot(message);
    return;
  }

  if (message.type === 'overlay-stop' && activeSession?.targetTab.tabId === tabId) {
    await activeSession.stop(message.reason);
  }
}

class ActiveSession {
  readonly targetTab: TargetTabSnapshot;
  readonly viewModel: RecorderViewModel;
  private debuggerCapture: DebuggerCapture | null = null;
  private recorderMimeType = 'video/webm';
  private startedAtMs: number | null = null;
  private startedAtIso: string | null = null;
  private elapsedTimer: ReturnType<typeof setInterval> | null = null;
  private warningTimer: ReturnType<typeof setTimeout> | null = null;
  private autoStopTimer: ReturnType<typeof setTimeout> | null = null;
  private stopping = false;

  constructor(targetTab: TargetTabSnapshot) {
    this.targetTab = targetTab;
    this.viewModel = createIdleViewModel(targetTab);
  }

  async start(): Promise<void> {
    if (['preparing', 'recording', 'finalizing'].includes(this.viewModel.state)) {
      return;
    }

    this.clearError();
    this.startedAtMs = null;
    this.startedAtIso = null;
    this.viewModel.downloadedFileName = undefined;
    this.viewModel.warningMessage = undefined;
    this.viewModel.elapsedMs = 0;
    this.setState('preparing');

    try {
      await ensureOffscreenDocument();

      this.debuggerCapture = new DebuggerCapture(this.targetTab.tabId, {
        onDetached: (reason) => {
          if (this.viewModel.state === 'recording') {
            void this.failAndStop(
              'debugger_attach_failed',
              `Debugger detached while recording: ${reason}`,
            );
          }
        },
      });

      await this.debuggerCapture.start();

      const streamId = await getMediaStreamId(this.targetTab.tabId);
      const offscreenResponse = await browser.runtime.sendMessage({
        target: 'offscreen',
        type: 'offscreen-start-recording',
        streamId,
      }) as OffscreenStartRecordingResponse | { error: string };

      if ('error' in offscreenResponse) {
        throw new Error(offscreenResponse.error);
      }

      this.recorderMimeType = offscreenResponse.mimeType;
      this.startedAtMs = Date.now();
      this.startedAtIso = new Date(this.startedAtMs).toISOString();
      this.installTimers();
      this.setState('recording');
    } catch (error) {
      await this.cleanupDebugger();
      this.fail(
        inferErrorCode(error),
        error instanceof Error ? error.message : 'Failed to start the recorder.',
      );
    }
  }

  async stop(reason: string): Promise<void> {
    if (this.stopping || !['recording', 'error'].includes(this.viewModel.state)) {
      return;
    }

    this.stopping = true;
    this.clearTimers();
    this.setState('finalizing');

    try {
      const offscreenResult = await browser.runtime.sendMessage({
        target: 'offscreen',
        type: 'offscreen-stop-recording',
      }) as OffscreenStopRecordingResponse | { error: string };

      if ('error' in offscreenResult) {
        throw new Error(offscreenResult.error);
      }

      this.recorderMimeType = offscreenResult.mimeType;

      const artifacts = this.debuggerCapture
        ? await this.debuggerCapture.stop()
        : {
            consoleEvents: [],
            runtimeErrors: [],
            networkEvents: [],
            navigationEvents: [],
            screenshots: [],
          };
      this.debuggerCapture = null;

      const manifest = browser.runtime.getManifest();
      const fileName = buildArchiveName(this.targetTab.url);
      const archiveResult = await browser.runtime.sendMessage({
        target: 'offscreen',
        type: 'offscreen-build-archive',
        bundleInput: {
          artifacts,
          extensionVersion: manifest.version,
          recorderMimeType: this.recorderMimeType,
          startedAt: offscreenResult.startedAt ?? this.startedAtIso ?? new Date().toISOString(),
          stopReason: reason,
          stoppedAt: offscreenResult.stoppedAt,
          targetTab: this.targetTab,
        },
      }) as OffscreenBuildArchiveResponse | { error: string };

      if ('error' in archiveResult) {
        throw new Error(archiveResult.error);
      }

      const zipBlob = await getArchiveBlob(archiveResult.archiveId);
      if (!zipBlob) {
        throw new Error('The finished archive could not be loaded from local storage.');
      }

      try {
        await browser.downloads.download({
          url: await blobToDataUrl(zipBlob),
          filename: fileName,
          saveAs: true,
        });
      } finally {
        await deleteArchiveBlob(archiveResult.archiveId).catch(() => undefined);
      }

      scheduleOffscreenCleanup();

      this.viewModel.downloadedFileName = fileName;
      if (this.viewModel.errorCode) {
        this.setState('error');
      } else {
        this.setState('downloaded');
      }
    } catch (error) {
      this.fail(
        'zip_failed',
        error instanceof Error ? error.message : 'Failed to build the download bundle.',
      );
    } finally {
      this.clearTimers();
      scheduleOffscreenCleanup();
      activeSession = null;
      this.stopping = false;
      this.emit();
    }
  }

  emit(): void {
    const port = overlayPorts.get(this.targetTab.tabId);
    if (port) {
      sendUpdate(port, this.viewModel);
    }
  }

  async captureHighlightedElementScreenshot(message: Extract<ContentPortMessage, { type: 'overlay-capture-screenshot' }>): Promise<void> {
    if (this.viewModel.state !== 'recording' || !this.debuggerCapture) {
      return;
    }

    await this.debuggerCapture.captureScreenshot({
      rect: message.rect,
      target: message.target,
    }).catch(() => undefined);
  }

  private async cleanupDebugger(): Promise<void> {
    if (!this.debuggerCapture) {
      return;
    }

    const capture = this.debuggerCapture;
    this.debuggerCapture = null;
    await capture.stop().catch(() => undefined);
  }

  private installTimers(): void {
    this.clearTimers();
    this.elapsedTimer = setInterval(() => {
      if (!this.startedAtMs) {
        return;
      }

      this.viewModel.elapsedMs = Date.now() - this.startedAtMs;
      this.emit();
    }, 1000);

    this.warningTimer = setTimeout(() => {
      this.viewModel.warningMessage = 'This session will auto-stop in about 2 minutes.';
      this.emit();
    }, EIGHT_MINUTES_MS);

    this.autoStopTimer = setTimeout(() => {
      this.viewModel.warningMessage = 'Auto-stopping because the 10 minute cap was reached.';
      void this.stop('auto-stop');
    }, TEN_MINUTES_MS);
  }

  private clearTimers(): void {
    if (this.elapsedTimer) {
      clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }

    if (this.warningTimer) {
      clearTimeout(this.warningTimer);
      this.warningTimer = null;
    }

    if (this.autoStopTimer) {
      clearTimeout(this.autoStopTimer);
      this.autoStopTimer = null;
    }
  }

  private setState(state: RecorderViewModel['state']): void {
    this.viewModel.state = state;
    this.emit();
  }

  private clearError(): void {
    this.viewModel.errorCode = undefined;
    this.viewModel.errorMessage = undefined;
  }

  private fail(errorCode: RecorderErrorCode, message: string): void {
    this.viewModel.errorCode = errorCode;
    this.viewModel.errorMessage = message;
    this.viewModel.warningMessage = undefined;
    this.setState('error');
  }

  private async failAndStop(errorCode: RecorderErrorCode, message: string): Promise<void> {
    this.viewModel.errorCode = errorCode;
    this.viewModel.errorMessage = message;
    await this.stop('error-stop');
  }
}

async function resolveTargetTab(tabId: number): Promise<TargetTabSnapshot> {
  const tab = await browser.tabs.get(tabId);
  return {
    tabId,
    title: tab.title ?? 'Unknown tab',
    url: tab.url ?? '',
  };
}

function createIdleViewModel(targetTab: TargetTabSnapshot): RecorderViewModel {
  return {
    state: 'idle',
    targetTab,
    elapsedMs: 0,
  };
}

function createErrorViewModel(
  targetTab: TargetTabSnapshot,
  errorCode: RecorderErrorCode,
  errorMessage: string,
): RecorderViewModel {
  return {
    ...createIdleViewModel(targetTab),
    state: 'error',
    errorCode,
    errorMessage,
  };
}

function sendUpdate(port: chrome.runtime.Port, viewModel: RecorderViewModel): void {
  const message: BackgroundSessionUpdateMessage = {
    type: 'session-update',
    viewModel: structuredClone(viewModel),
  };
  port.postMessage(message);
}

async function ensureOffscreenDocument(): Promise<void> {
  if (offscreenCleanupTimer) {
    clearTimeout(offscreenCleanupTimer);
    offscreenCleanupTimer = null;
  }

  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL('/offscreen.html')],
  });

  if (contexts.length > 0) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA', 'BLOBS'],
    justification: 'TraceDrop records tab video and microphone audio without opening a new tab.',
  });
}

async function closeOffscreenDocument(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL('/offscreen.html')],
  });

  if (contexts.length === 0) {
    return;
  }

  await chrome.offscreen.closeDocument().catch(() => undefined);
}

function scheduleOffscreenCleanup(): void {
  if (offscreenCleanupTimer) {
    clearTimeout(offscreenCleanupTimer);
  }

  offscreenCleanupTimer = setTimeout(() => {
    void browser.runtime
      .sendMessage({
        target: 'offscreen',
        type: 'offscreen-clear-archive',
      })
      .catch(() => undefined)
      .finally(() => {
        void closeOffscreenDocument();
      });
    offscreenCleanupTimer = null;
  }, 60_000);
}

function inferErrorCode(error: unknown): RecorderErrorCode {
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (message.includes('microphone') || message.includes('permission')) {
    return 'mic_denied';
  }

  if (message.includes('debugger')) {
    return 'debugger_attach_failed';
  }

  return 'tab_capture_failed';
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x6000;
  let base64 = '';

  for (let index = 0; index < bytes.length; index += chunkSize) {
    const slice = bytes.subarray(index, index + chunkSize);
    let binary = '';
    for (const byte of slice) {
      binary += String.fromCharCode(byte);
    }
    base64 += btoa(binary);
  }

  return `data:${blob.type || 'application/zip'};base64,${base64}`;
}
