const DEBUGGER_PROTOCOL_VERSION = '1.3';

export async function attachDebugger(tabId: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    chrome.debugger.attach({ tabId }, DEBUGGER_PROTOCOL_VERSION, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve();
    });
  });
}

export async function detachDebugger(tabId: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    chrome.debugger.detach({ tabId }, () => {
      const error = chrome.runtime.lastError;
      if (
        error &&
        !(error.message ?? '').includes('Detached while handling command')
      ) {
        reject(new Error(error.message ?? 'Chrome could not detach the debugger.'));
        return;
      }

      resolve();
    });
  });
}

export async function sendDebuggerCommand<TResult = unknown>(
  tabId: number,
  method: string,
  params?: Record<string, unknown>,
): Promise<TResult> {
  return new Promise<TResult>((resolve, reject) => {
    const callback = (result: TResult) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve(result);
    };

    if (params) {
      chrome.debugger.sendCommand({ tabId }, method, params, callback as never);
      return;
    }

    chrome.debugger.sendCommand({ tabId }, method, callback as never);
  });
}

export async function getMediaStreamId(
  targetTabId: number,
  consumerTabId?: number,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId(
      {
        targetTabId,
        consumerTabId,
      },
      (streamId) => {
        const error = chrome.runtime.lastError;
        if (error || !streamId) {
          reject(
            new Error(
              error?.message ?? 'Chrome did not return a tab capture stream ID.',
            ),
          );
          return;
        }

        resolve(streamId);
      },
    );
  });
}
