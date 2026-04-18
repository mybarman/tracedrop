import {
  attachDebugger,
  detachDebugger,
  sendDebuggerCommand,
} from './chrome-promises';
import {
  decodeResponseBody,
  isTextLikeMimeType,
  normalizeHeaders,
  redactHeaders,
  redactUrl,
  sanitizeTextPreview,
} from './redaction';
import type {
  ConsoleEvent,
  DebuggerArtifacts,
  NavigationEvent,
  NetworkEvent,
  RuntimeErrorEvent,
  ScreenshotRect,
  ScreenshotTarget,
  ScreenshotArtifact,
} from './types';
const encoder = new TextEncoder();
const BODY_PREVIEW_LIMIT = 16 * 1024;

interface RemoteObjectPreviewProperty {
  name: string;
  type?: string;
  value?: string;
}

interface RuntimeRemoteObjectLike {
  description?: string;
  preview?: {
    subtype?: string;
    properties: RemoteObjectPreviewProperty[];
  };
  subtype?: string;
  type: string;
  unserializableValue?: string;
  value?: unknown;
}

interface RuntimeStackTraceLike {
  callFrames: Array<{
    functionName?: string;
    url: string;
    lineNumber: number;
    columnNumber: number;
  }>;
}

interface ConsoleApiCalledParams {
  args?: RuntimeRemoteObjectLike[];
  stackTrace?: RuntimeStackTraceLike;
  type: string;
}

interface RuntimeExceptionThrownParams {
  exceptionDetails: {
    columnNumber?: number;
    exception?: {
      description?: string;
    };
    lineNumber?: number;
    stackTrace?: RuntimeStackTraceLike;
    text?: string;
    url?: string;
  };
}

interface LogEntryAddedParams {
  entry: {
    level: string;
    lineNumber?: number;
    stackTrace?: RuntimeStackTraceLike;
    text: string;
    timestamp?: number;
    url?: string;
  };
}

interface PageFrameNavigatedParams {
  frame: {
    id: string;
    name?: string;
    parentId?: string;
    url: string;
  };
}

interface PageLifecycleEventParams {
  frameId: string;
  name: string;
}

interface NetworkRequestWillBeSentParams {
  initiator?: {
    type?: string;
  };
  redirectResponse?: {
    headers?: Record<string, string | number | boolean>;
    mimeType?: string;
    status?: number;
  };
  request: {
    headers?: Record<string, string | number | boolean>;
    method: string;
    postData?: string;
    url: string;
  };
  requestId: string;
  timestamp?: number;
  type?: string;
  wallTime?: number;
}

interface NetworkResponseReceivedParams {
  requestId: string;
  response: {
    headers?: Record<string, string | number | boolean>;
    mimeType?: string;
    status?: number;
    timing?: {
      receiveHeadersEnd?: number;
      requestTime?: number;
    };
  };
  type?: string;
}

interface NetworkLoadingFinishedParams {
  encodedDataLength?: number;
  requestId: string;
}

interface NetworkLoadingFailedParams {
  errorText?: string;
  requestId: string;
}

interface PendingRequest {
  requestId: string;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestPreview?: string;
  responseHeaders: Record<string, string>;
  responsePreview?: string;
  initiator?: string;
  resourceType?: string;
  startedAt: string;
  startedTimestamp?: number;
  status?: number;
  mimeType?: string;
  requestTime?: number;
  receiveHeadersEnd?: number;
  requestBodyBytes?: number;
  responseBodyBytes?: number;
  transferSize?: number;
  redactions: string[];
  errorText?: string;
}

interface DebuggerCaptureOptions {
  onDetached: (message: string) => void;
}

interface PageCaptureScreenshotResult {
  data: string;
}

export class DebuggerCapture {
  private readonly tabId: number;
  private readonly options: DebuggerCaptureOptions;
  private readonly consoleEvents: ConsoleEvent[] = [];
  private readonly runtimeErrors: RuntimeErrorEvent[] = [];
  private readonly networkEvents: NetworkEvent[] = [];
  private readonly navigationEvents: NavigationEvent[] = [];
  private readonly screenshots: ScreenshotArtifact[] = [];
  private readonly pendingRequests = new Map<string, PendingRequest>();
  private readonly pendingTasks = new Set<Promise<void>>();
  private readonly onEvent = (
    source: chrome.debugger.Debuggee,
    method: string,
    params?: object,
  ) => {
    if (source.tabId !== this.tabId) {
      return;
    }

    const task = this.handleEvent(method, params);
    this.pendingTasks.add(task);
    void task.finally(() => this.pendingTasks.delete(task));
  };

  private readonly onDetach = (
    source: chrome.debugger.Debuggee,
    reason: string,
  ) => {
    if (source.tabId !== this.tabId || this.stopped) {
      return;
    }

    this.runtimeErrors.push({
      timestamp: new Date().toISOString(),
      message: `Debugger detached unexpectedly: ${reason}`,
      source: 'chrome.debugger.onDetach',
    });
    this.options.onDetached(reason);
  };

  private rootFrameId?: string;
  private screenshotCounter = 0;
  private stopped = false;

  constructor(tabId: number, options: DebuggerCaptureOptions) {
    this.tabId = tabId;
    this.options = options;
  }

  async start(): Promise<void> {
    try {
      await attachDebugger(this.tabId);
      chrome.debugger.onEvent.addListener(this.onEvent);
      chrome.debugger.onDetach.addListener(this.onDetach);

      await sendDebuggerCommand(this.tabId, 'Network.enable', {
        maxPostDataSize: BODY_PREVIEW_LIMIT,
      });
      await sendDebuggerCommand(this.tabId, 'Runtime.enable');
      await sendDebuggerCommand(this.tabId, 'Page.enable');
      await sendDebuggerCommand(this.tabId, 'Page.setLifecycleEventsEnabled', {
        enabled: true,
      });
      await sendDebuggerCommand(this.tabId, 'Log.enable');
    } catch (error) {
      await this.safeDetach();
      throw error;
    }
  }

  async stop(): Promise<DebuggerArtifacts> {
    this.stopped = true;
    await this.waitForPendingTasks();
    this.flushOpenRequests('failed', 'Capture ended before the request completed.');
    await this.safeDetach();
    return {
      consoleEvents: [...this.consoleEvents],
      runtimeErrors: [...this.runtimeErrors],
      networkEvents: [...this.networkEvents],
      navigationEvents: [...this.navigationEvents],
      screenshots: [...this.screenshots],
    };
  }

  async captureScreenshot(input: {
    rect: ScreenshotRect;
    target?: ScreenshotTarget;
  }): Promise<void> {
    if (this.stopped) {
      return;
    }

    const result = await sendDebuggerCommand<PageCaptureScreenshotResult>(
      this.tabId,
      'Page.captureScreenshot',
      {
        format: 'png',
        fromSurface: true,
      },
    );

    this.screenshotCounter += 1;
    const artifact: ScreenshotArtifact = {
      capturedAt: new Date().toISOString(),
      dataBase64: result.data,
      fileName: `highlight-${String(this.screenshotCounter).padStart(3, '0')}.png`,
      format: 'png',
      id: `highlight-${this.screenshotCounter}`,
      rect: input.rect,
      target: input.target,
      trigger: 'element-outline-click',
    };

    this.screenshots.push(artifact);
  }

  private async safeDetach(): Promise<void> {
    chrome.debugger.onEvent.removeListener(this.onEvent);
    chrome.debugger.onDetach.removeListener(this.onDetach);

    try {
      await detachDebugger(this.tabId);
    } catch (_error) {
      // Ignore detach races during finalization.
    }
  }

  private async waitForPendingTasks(): Promise<void> {
    while (this.pendingTasks.size > 0) {
      await Promise.allSettled([...this.pendingTasks]);
    }
  }

  private async handleEvent(method: string, params?: object): Promise<void> {
    switch (method) {
      case 'Runtime.consoleAPICalled':
        this.recordConsole(params as ConsoleApiCalledParams);
        break;
      case 'Runtime.exceptionThrown':
        this.recordRuntimeException(params as RuntimeExceptionThrownParams);
        break;
      case 'Log.entryAdded':
        this.recordLogEntry(params as LogEntryAddedParams);
        break;
      case 'Page.frameNavigated':
        this.recordFrameNavigation(params as PageFrameNavigatedParams);
        break;
      case 'Page.lifecycleEvent':
        this.recordLifecycle(params as PageLifecycleEventParams);
        break;
      case 'Page.domContentEventFired':
        this.recordNavigation({
          timestamp: new Date().toISOString(),
          kind: 'domContentLoaded',
        });
        break;
      case 'Page.loadEventFired':
        this.recordNavigation({
          timestamp: new Date().toISOString(),
          kind: 'loadEventFired',
        });
        break;
      case 'Network.requestWillBeSent':
        this.recordRequestWillBeSent(params as NetworkRequestWillBeSentParams);
        break;
      case 'Network.responseReceived':
        this.recordResponseReceived(params as NetworkResponseReceivedParams);
        break;
      case 'Network.loadingFinished':
        await this.recordLoadingFinished(params as NetworkLoadingFinishedParams);
        break;
      case 'Network.loadingFailed':
        this.recordLoadingFailed(params as NetworkLoadingFailedParams);
        break;
      default:
        break;
    }
  }

  private recordConsole(params: ConsoleApiCalledParams): void {
    const event: ConsoleEvent = {
      timestamp: new Date().toISOString(),
      level: params.type,
      args: (params.args ?? []).map(serializeRemoteObject),
      stack: stackTraceToString(params.stackTrace),
      source: 'Runtime.consoleAPICalled',
    };

    this.consoleEvents.push(event);
  }

  private recordRuntimeException(
    params: RuntimeExceptionThrownParams,
  ): void {
    const details = params.exceptionDetails;
    const event: RuntimeErrorEvent = {
      timestamp: new Date().toISOString(),
      message:
        details.exception?.description ??
        details.text ??
        'A runtime exception was reported.',
      stack: stackTraceToString(details.stackTrace),
      url: details.url,
      line: details.lineNumber,
      column: details.columnNumber,
      source: 'Runtime.exceptionThrown',
    };

    this.runtimeErrors.push(event);
  }

  private recordLogEntry(params: LogEntryAddedParams): void {
    const entry = params.entry;
    const consoleEvent: ConsoleEvent = {
      timestamp: new Date(entry.timestamp ?? Date.now()).toISOString(),
      level: entry.level,
      args: [entry.text],
      stack: stackTraceToString(entry.stackTrace),
      source: 'Log.entryAdded',
    };

    this.consoleEvents.push(consoleEvent);

    if (entry.level === 'error') {
      const runtimeEvent: RuntimeErrorEvent = {
        timestamp: new Date(entry.timestamp ?? Date.now()).toISOString(),
        message: entry.text,
        stack: stackTraceToString(entry.stackTrace),
        url: entry.url,
        line: entry.lineNumber,
        source: 'Log.entryAdded',
      };

      this.runtimeErrors.push(runtimeEvent);
    }
  }

  private recordFrameNavigation(
    params: PageFrameNavigatedParams,
  ): void {
    const frame = params.frame;
    if (frame.parentId) {
      return;
    }

    this.rootFrameId = frame.id;
    this.recordNavigation({
      timestamp: new Date().toISOString(),
      kind: 'frameNavigated',
      url: frame.url,
      title: frame.name || frame.url,
      lifecycle: 'navigated',
    });
  }

  private recordLifecycle(params: PageLifecycleEventParams): void {
    if (this.rootFrameId && params.frameId !== this.rootFrameId) {
      return;
    }

    this.recordNavigation({
      timestamp: new Date().toISOString(),
      kind: 'lifecycle',
      lifecycle: params.name,
    });
  }

  private recordNavigation(event: NavigationEvent): void {
    this.navigationEvents.push(event);
  }

  private recordRequestWillBeSent(
    params: NetworkRequestWillBeSentParams,
  ): void {
    if (params.redirectResponse) {
      const pending = this.pendingRequests.get(params.requestId);
      if (pending) {
        pending.status = params.redirectResponse.status;
        pending.mimeType = params.redirectResponse.mimeType;
        pending.responseHeaders = normalizeHeaders(params.redirectResponse.headers);
        this.finalizeRequest(pending, 'redirected');
      }
    }

    const redactedUrl = redactUrl(params.request.url);
    const redactedRequestHeaders = redactHeaders(normalizeHeaders(params.request.headers));
    const sanitizedRequestPreview = sanitizeTextPreview(
      params.request.postData,
      params.request.headers?.['content-type']?.toString(),
    );

    const pending: PendingRequest = {
      requestId: params.requestId,
      method: params.request.method,
      url: redactedUrl.value,
      requestHeaders: redactedRequestHeaders.value,
      requestPreview: sanitizedRequestPreview.value,
      responseHeaders: {},
      initiator: params.initiator?.type,
      resourceType: params.type,
      startedAt: params.wallTime
        ? new Date(params.wallTime * 1000).toISOString()
        : new Date().toISOString(),
      startedTimestamp: params.timestamp,
      requestBodyBytes: params.request.postData ? encoder.encode(params.request.postData).byteLength : undefined,
      redactions: [
        ...redactedUrl.redactions,
        ...redactedRequestHeaders.redactions,
        ...sanitizedRequestPreview.redactions,
      ],
    };

    this.pendingRequests.set(params.requestId, pending);
  }

  private recordResponseReceived(
    params: NetworkResponseReceivedParams,
  ): void {
    const pending = this.pendingRequests.get(params.requestId);
    if (!pending) {
      return;
    }

    const responseHeaders = redactHeaders(normalizeHeaders(params.response.headers));

    pending.status = params.response.status;
    pending.mimeType = params.response.mimeType;
    pending.resourceType = params.type;
    pending.responseHeaders = responseHeaders.value;
    pending.redactions.push(...responseHeaders.redactions);
    pending.requestTime = params.response.timing?.requestTime;
    pending.receiveHeadersEnd = params.response.timing?.receiveHeadersEnd;
  }

  private async recordLoadingFinished(
    params: NetworkLoadingFinishedParams,
  ): Promise<void> {
    const pending = this.pendingRequests.get(params.requestId);
    if (!pending) {
      return;
    }

    pending.transferSize = params.encodedDataLength;

    if (pending.mimeType && isTextLikeMimeType(pending.mimeType)) {
      try {
        const response = await sendDebuggerCommand<{
          body: string;
          base64Encoded: boolean;
        }>(this.tabId, 'Network.getResponseBody', {
          requestId: params.requestId,
        });

        const decoded = decodeResponseBody(response.body, response.base64Encoded);
        const preview = sanitizeTextPreview(decoded, pending.mimeType);
        pending.responsePreview = preview.value;
        pending.redactions.push(...preview.redactions);
        pending.responseBodyBytes = decoded ? encoder.encode(decoded).byteLength : undefined;
      } catch (_error) {
        // Some requests do not allow reading the response body. Keep the lifecycle event.
      }
    }

    this.finalizeRequest(pending, 'completed');
  }

  private recordLoadingFailed(
    params: NetworkLoadingFailedParams,
  ): void {
    const pending = this.pendingRequests.get(params.requestId);
    if (!pending) {
      return;
    }

    pending.errorText = params.errorText;
    this.finalizeRequest(pending, 'failed');
  }

  private finalizeRequest(
    pending: PendingRequest,
    phase: NetworkEvent['phase'],
  ): void {
    this.pendingRequests.delete(pending.requestId);

    const event: NetworkEvent = {
      requestId: pending.requestId,
      phase,
      timestamp: pending.startedAt,
      method: pending.method,
      url: pending.url,
      status: pending.status,
      mimeType: pending.mimeType,
      resourceType: pending.resourceType,
      initiator: pending.initiator,
      timing: {
        totalMs:
          pending.startedTimestamp && pending.requestTime
            ? Math.max(0, Math.round((pending.startedTimestamp - pending.requestTime) * 1000))
            : undefined,
        requestTime: pending.requestTime,
        receiveHeadersEnd: pending.receiveHeadersEnd,
      },
      sizes: {
        requestBodyBytes: pending.requestBodyBytes,
        responseBodyBytes: pending.responseBodyBytes,
        transferSize: pending.transferSize,
      },
      requestHeaders: pending.requestHeaders,
      responseHeaders: pending.responseHeaders,
      requestPreview: pending.requestPreview,
      responsePreview: pending.responsePreview,
      errorText: pending.errorText,
      redactions: dedupe(pending.redactions),
    };

    this.networkEvents.push(event);
  }

  private flushOpenRequests(
    phase: NetworkEvent['phase'],
    errorText: string,
  ): void {
    for (const pending of this.pendingRequests.values()) {
      pending.errorText = pending.errorText ?? errorText;
      this.finalizeRequest(pending, phase);
    }
  }
}

function serializeRemoteObject(
  object: RuntimeRemoteObjectLike,
): unknown {
  if ('value' in object && object.value !== undefined) {
    return object.value;
  }

  if (object.unserializableValue) {
    return object.unserializableValue;
  }

  if (object.subtype === 'null') {
    return null;
  }

  if (object.preview) {
    if (object.preview.subtype === 'array') {
      return object.preview.properties.map(
        (property: RemoteObjectPreviewProperty) => property.value ?? property.name,
      );
    }

    return Object.fromEntries(
      object.preview.properties.map((property: RemoteObjectPreviewProperty) => [
        property.name,
        property.value ?? property.type,
      ]),
    );
  }

  return object.description ?? `[${object.type}]`;
}

function stackTraceToString(
  stackTrace?: RuntimeStackTraceLike,
): string | undefined {
  if (!stackTrace || !('callFrames' in stackTrace) || !stackTrace.callFrames.length) {
    return undefined;
  }

  return stackTrace.callFrames
    .map(
      (frame: RuntimeStackTraceLike['callFrames'][number]) =>
        `${frame.functionName || '<anonymous>'} (${frame.url}:${frame.lineNumber}:${frame.columnNumber})`,
    )
    .join('\n');
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}
