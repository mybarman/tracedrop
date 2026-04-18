import ReactDOM from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  buildOutlineStyle,
  createElementOutline,
  resolveHighlightTarget,
  summarizeTarget,
} from '../lib/content-highlight';
import '../lib/content-overlay.css';
import {
  ClockIcon,
  CloseIcon,
  CursorIcon,
  ExpandIcon,
  IconButton,
  MinimizeIcon,
  RecordIcon,
  StateDot,
  StopIcon,
} from '../lib/content-overlay-ui';
import { formatDuration } from '../lib/format';
import type {
  BackgroundSessionUpdateMessage,
  ContentPortMessage,
  ToggleOverlayMessage,
} from '../lib/messages';
import type { ElementOutline } from '../lib/content-highlight';
import type { RecorderViewModel } from '../lib/types';

const ROOT_ID = 'trace-drop-overlay-root';
const OUTLINE_LOCK_DURATION_MS = 2200;
const SCREENSHOT_CAPTURE_DELAY_MS = 140;
const SCREENSHOT_TOAST_DURATION_MS = 1600;

const INITIAL_VIEW_MODEL: RecorderViewModel = {
  state: 'idle',
  targetTab: null,
  elapsedMs: 0,
};

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',
  async main() {
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement('div');
      root.id = ROOT_ID;
      document.documentElement.appendChild(root);
    }

    ReactDOM.createRoot(root).render(<ContentApp />);
  },
});

function ContentApp() {
  const [visible, setVisible] = useState(false);
  const [outlineEnabled, setOutlineEnabled] = useState(true);
  const [minimized, setMinimized] = useState(false);
  const [position, setPosition] = useState({ x: 16, y: 16 });
  const [viewModel, setViewModel] = useState<RecorderViewModel>(INITIAL_VIEW_MODEL);
  const [hoverOutline, setHoverOutline] = useState<ElementOutline | null>(null);
  const [lockedOutline, setLockedOutline] = useState<ElementOutline | null>(null);
  const [showScreenshotToast, setShowScreenshotToast] = useState(false);
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const outlineLockTimerRef = useRef<number | null>(null);
  const screenshotToastTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    const port = browser.runtime.connect({ name: 'trace-drop-overlay' });
    portRef.current = port;

    const handlePortMessage = (message: BackgroundSessionUpdateMessage) => {
      if (message.type !== 'session-update') {
        return;
      }

      setViewModel(message.viewModel);
      if (['preparing', 'recording', 'finalizing', 'error', 'downloaded'].includes(message.viewModel.state)) {
        setVisible(true);
      }
    };

    const handleRuntimeMessage = (message: ToggleOverlayMessage) => {
      if (message.type !== 'toggle-overlay') {
        return;
      }

      setVisible((current) => !current);
    };

    port.onMessage.addListener(handlePortMessage);
    browser.runtime.onMessage.addListener(handleRuntimeMessage);
    port.postMessage({ type: 'overlay-request-state' } as ContentPortMessage);

    return () => {
      browser.runtime.onMessage.removeListener(handleRuntimeMessage);
      port.onMessage.removeListener(handlePortMessage);
      port.disconnect();
      portRef.current = null;
    };
  }, []);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState || dragState.pointerId !== event.pointerId) {
        return;
      }

      setPosition({
        x: Math.max(8, dragState.originX + (event.clientX - dragState.startX)),
        y: Math.max(8, dragState.originY + (event.clientY - dragState.startY)),
      });
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (dragStateRef.current?.pointerId === event.pointerId) {
        dragStateRef.current = null;
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (outlineLockTimerRef.current) {
        window.clearTimeout(outlineLockTimerRef.current);
        outlineLockTimerRef.current = null;
      }

      if (screenshotToastTimerRef.current) {
        window.clearTimeout(screenshotToastTimerRef.current);
        screenshotToastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (viewModel.state !== 'recording' || !outlineEnabled) {
      setHoverOutline(null);
      setLockedOutline(null);
      return;
    }

    const clearLockedOutline = () => {
      if (outlineLockTimerRef.current) {
        window.clearTimeout(outlineLockTimerRef.current);
        outlineLockTimerRef.current = null;
      }
      setLockedOutline(null);
    };

    const handlePointerMove = (event: PointerEvent) => {
      const targetElement = resolveHighlightTarget(ROOT_ID, event.target);
      setHoverOutline(targetElement ? createElementOutline(targetElement, 'hover') : null);
    };

    const handlePointerDown = (event: PointerEvent) => {
      const targetElement = resolveHighlightTarget(ROOT_ID, event.target);
      if (!targetElement) {
        return;
      }

      if (event.altKey) {
        event.preventDefault();
        event.stopPropagation();
      }

      const outline = createElementOutline(targetElement, `locked-${Date.now()}`);
      clearLockedOutline();
      setLockedOutline(outline);
      outlineLockTimerRef.current = window.setTimeout(() => {
        setLockedOutline(null);
        outlineLockTimerRef.current = null;
      }, OUTLINE_LOCK_DURATION_MS);

      if (event.altKey) {
        if (screenshotToastTimerRef.current) {
          window.clearTimeout(screenshotToastTimerRef.current);
        }
        setShowScreenshotToast(true);
        screenshotToastTimerRef.current = window.setTimeout(() => {
          setShowScreenshotToast(false);
          screenshotToastTimerRef.current = null;
        }, SCREENSHOT_TOAST_DURATION_MS);

        window.setTimeout(() => {
          portRef.current?.postMessage({
            type: 'overlay-capture-screenshot',
            rect: {
              top: outline.top,
              left: outline.left,
              width: outline.width,
              height: outline.height,
            },
            target: summarizeTarget(targetElement),
          } as ContentPortMessage);
        }, SCREENSHOT_CAPTURE_DELAY_MS);
      }
    };

    const handlePointerLeave = () => {
      setHoverOutline(null);
    };

    const suppressAltClick = (event: MouseEvent) => {
      const targetElement = resolveHighlightTarget(ROOT_ID, event.target);
      if (!targetElement || !event.altKey) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };

    window.addEventListener('pointermove', handlePointerMove, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('click', suppressAltClick, true);
    window.addEventListener('blur', handlePointerLeave);
    document.addEventListener('mouseleave', handlePointerLeave);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('click', suppressAltClick, true);
      window.removeEventListener('blur', handlePointerLeave);
      document.removeEventListener('mouseleave', handlePointerLeave);
      clearLockedOutline();
      setHoverOutline(null);
    };
  }, [outlineEnabled, viewModel.state]);

  const canStart = ['idle', 'downloaded', 'error'].includes(viewModel.state);
  const canStop = viewModel.state === 'recording';
  const shellStyle = {
    top: `${position.y}px`,
    left: `${position.x}px`,
  };

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) {
      return;
    }

    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: position.x,
      originY: position.y,
    };
  };

  const startCapture = () => {
    portRef.current?.postMessage({ type: 'overlay-start' } as ContentPortMessage);
  };

  const stopCapture = () => {
    portRef.current?.postMessage({
      type: 'overlay-stop',
      reason: 'manual-stop',
    } as ContentPortMessage);
  };

  if (!visible && viewModel.state !== 'recording') {
    return null;
  }

  const title = viewModel.targetTab?.title ?? document.title;
  const subtitle = viewModel.targetTab?.url ?? window.location.href;

  if (minimized) {
    return (
      <div className="trace-drop-shell" style={shellStyle}>
        <div className="trace-drop-pill" onPointerDown={startDrag} role="dialog" aria-label="TraceDrop recorder minimized">
          <div className="trace-drop-pill-copy">
            <span className="trace-drop-pill-brand">TraceDrop</span>
            <span className="trace-drop-pill-meta">
              <StateDot state={viewModel.state} />
              {formatDuration(viewModel.elapsedMs)}
            </span>
          </div>
          <div className="trace-drop-pill-actions">
            <IconButton
              active={outlineEnabled}
              ariaLabel={outlineEnabled ? 'Disable element outline' : 'Enable element outline'}
              icon={<CursorIcon />}
              onClick={() => setOutlineEnabled((current) => !current)}
              tooltip={
                outlineEnabled
                  ? 'Element outline on. Alt/Option-click to save a screenshot'
                  : 'Element outline off'
              }
            />
            <IconButton
              ariaLabel="Stop capture"
              disabled={!canStop}
              icon={<StopIcon />}
              onClick={stopCapture}
              tooltip="Stop capture"
              variant="danger"
            />
            <IconButton
              ariaLabel="Expand recorder"
              icon={<ExpandIcon />}
              onClick={() => setMinimized(false)}
              tooltip="Expand recorder"
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {viewModel.state === 'recording' && outlineEnabled ? (
        <div className="trace-drop-outline-layer" aria-hidden="true">
          {hoverOutline ? (
            <span
              className="trace-drop-element-outline trace-drop-element-outline-hover"
              style={buildOutlineStyle(hoverOutline)}
            />
          ) : null}
          {lockedOutline ? (
            <span
              className="trace-drop-element-outline trace-drop-element-outline-locked"
              style={buildOutlineStyle(lockedOutline)}
            />
          ) : null}
        </div>
      ) : null}

      {showScreenshotToast ? (
        <div className="trace-drop-toast" role="status" aria-live="polite">
          Screenshot saved to report
        </div>
      ) : null}

      <div className="trace-drop-shell" style={shellStyle}>
        <div className="trace-drop-card" role="dialog" aria-label="TraceDrop recorder">
          <div className="trace-drop-topbar trace-drop-draggable" onPointerDown={startDrag}>
            <div className="trace-drop-brand-stack">
              <p className="trace-drop-kicker">TraceDrop</p>
              <div className="trace-drop-status-row">
                <StateDot state={viewModel.state} />
                <span className="trace-drop-title" title={title}>{title}</span>
              </div>
            </div>

            <div className="trace-drop-topbar-actions">
              <IconButton
                ariaLabel="Minimize recorder"
                icon={<MinimizeIcon />}
                onClick={() => setMinimized(true)}
                tooltip="Minimize"
              />
              <IconButton
                ariaLabel="Hide recorder"
                icon={<CloseIcon />}
                onClick={() => setVisible(false)}
                tooltip="Hide"
              />
            </div>
          </div>

          <p className="trace-drop-subtitle" title={subtitle}>{subtitle}</p>

          <div className="trace-drop-controls">
            <span className="trace-drop-meta-pill" title="Elapsed time">
              <ClockIcon />
              {formatDuration(viewModel.elapsedMs)}
            </span>
            <IconButton
              active={outlineEnabled}
              ariaLabel={outlineEnabled ? 'Disable element outline' : 'Enable element outline'}
              icon={<CursorIcon />}
              onClick={() => setOutlineEnabled((current) => !current)}
              tooltip={
                outlineEnabled
                  ? 'Element outline on. Alt/Option-click to save a screenshot'
                  : 'Element outline off'
              }
              variant="default"
            />
            <IconButton
              ariaLabel="Start capture"
              disabled={!canStart}
              icon={<RecordIcon />}
              large
              onClick={startCapture}
              tooltip="Start capture"
              variant="primary"
            />
            <IconButton
              ariaLabel="Stop capture"
              disabled={!canStop}
              icon={<StopIcon />}
              large
              onClick={stopCapture}
              tooltip="Stop capture"
              variant="danger"
            />
          </div>

          {viewModel.warningMessage ? (
            <p className="trace-drop-banner trace-drop-banner-warning">{viewModel.warningMessage}</p>
          ) : null}
          {viewModel.errorMessage ? (
            <p className="trace-drop-banner trace-drop-banner-error">{viewModel.errorMessage}</p>
          ) : null}
          {viewModel.downloadedFileName ? (
            <p className="trace-drop-banner trace-drop-banner-success" title={viewModel.downloadedFileName}>
              Saved {viewModel.downloadedFileName}
            </p>
          ) : null}
        </div>
      </div>
    </>
  );
}
