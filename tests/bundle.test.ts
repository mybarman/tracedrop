import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildBundle } from '../lib/bundle';

describe('buildBundle', () => {
  it('creates a local report archive with metadata, media, and screenshots', async () => {
    const bundle = await buildBundle({
      artifacts: {
        consoleEvents: [{ timestamp: '2026-04-18T10:00:00.000Z', level: 'log', args: ['hello'], source: 'Runtime.consoleAPICalled' }],
        runtimeErrors: [],
        networkEvents: [],
        navigationEvents: [],
        screenshots: [
          {
            capturedAt: '2026-04-18T10:00:01.000Z',
            dataBase64: 'aGVsbG8=',
            fileName: 'highlight-001.png',
            format: 'png',
            id: 'highlight-1',
            rect: { top: 10, left: 20, width: 100, height: 50 },
            trigger: 'element-outline-click',
            target: { tagName: 'button', text: 'Save' },
          },
        ],
      },
      extensionVersion: '0.1.0',
      recordingData: new Blob(['video-bytes'], { type: 'video/webm' }),
      recorderMimeType: 'video/webm',
      startedAt: '2026-04-18T10:00:00.000Z',
      stopReason: 'manual-stop',
      stoppedAt: '2026-04-18T10:01:00.000Z',
      targetTab: {
        tabId: 1,
        title: 'OpenWebUI',
        url: 'https://openwebui.com',
      },
    });

    const zip = await JSZip.loadAsync(await bundle.arrayBuffer());
    const fileNames = Object.keys(zip.files).sort();

    expect(fileNames).toContain('README.txt');
    expect(fileNames).toContain('metadata/session.json');
    expect(fileNames).toContain('media/recording.webm');
    expect(fileNames).toContain('runtime/console.ndjson');
    expect(fileNames).toContain('screenshots/highlight-001.png');
    expect(fileNames).toContain('screenshots/index.ndjson');

    const sessionJson = await zip.file('metadata/session.json')!.async('string');
    expect(sessionJson).toContain('"screenshots": 1');

    const screenshotIndex = await zip.file('screenshots/index.ndjson')!.async('string');
    expect(screenshotIndex).toContain('"fileName":"highlight-001.png"');
    expect(screenshotIndex).not.toContain('dataBase64');
  });
});
