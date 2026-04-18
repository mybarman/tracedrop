import JSZip from 'jszip';
import type { DebuggerArtifacts, TargetTabSnapshot } from './types';

export interface BundleInput {
  artifacts: DebuggerArtifacts;
  extensionVersion: string;
  recordingData: Blob | ArrayBuffer | null;
  recorderMimeType: string;
  startedAt: string;
  stopReason: string;
  stoppedAt: string;
  targetTab: TargetTabSnapshot;
}

export async function buildBundle(input: BundleInput): Promise<Blob> {
  const zip = new JSZip();
  const metadata = {
    extensionVersion: input.extensionVersion,
    startedAt: input.startedAt,
    stoppedAt: input.stoppedAt,
    stopReason: input.stopReason,
    targetTab: input.targetTab,
    redactionMode: 'headers-query-and-preview-redaction',
    eventCounts: {
      console: input.artifacts.consoleEvents.length,
      errors: input.artifacts.runtimeErrors.length,
      navigation: input.artifacts.navigationEvents.length,
      network: input.artifacts.networkEvents.length,
      screenshots: input.artifacts.screenshots.length,
    },
    recorderMimeType: input.recorderMimeType,
  };

  zip.file(
    'README.txt',
    [
      'Local Bug Reporter bundle',
      '',
      'This archive was captured fully locally inside the extension.',
      'No backend upload or cloud processing occurred as part of Stage 1.',
    ].join('\n'),
  );

  zip.file('metadata/session.json', JSON.stringify(metadata, null, 2));
  zip.file('runtime/console.ndjson', toNdjson(input.artifacts.consoleEvents));
  zip.file('runtime/errors.ndjson', toNdjson(input.artifacts.runtimeErrors));
  zip.file('network/requests.ndjson', toNdjson(input.artifacts.networkEvents));
  zip.file('page/navigation.ndjson', toNdjson(input.artifacts.navigationEvents));
  zip.file(
    'screenshots/index.ndjson',
    toNdjson(
      input.artifacts.screenshots.map(({ dataBase64, ...screenshot }) => screenshot),
    ),
  );

  for (const screenshot of input.artifacts.screenshots) {
    zip.file(`screenshots/${screenshot.fileName}`, screenshot.dataBase64, { base64: true });
  }

  if (input.recordingData) {
    zip.file(
      'media/recording.webm',
      input.recordingData instanceof Blob
        ? await input.recordingData.arrayBuffer()
        : input.recordingData,
    );
  }

  return zip.generateAsync({ type: 'blob' });
}

function toNdjson(values: unknown[]): string {
  if (!values.length) {
    return '';
  }

  return `${values.map((value) => JSON.stringify(value)).join('\n')}\n`;
}
