import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildArchiveName, formatBytes, formatDuration } from '../lib/format';

describe('format helpers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats durations as mm:ss', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(9_500)).toBe('00:09');
    expect(formatDuration(125_000)).toBe('02:05');
  });

  it('formats bytes across units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(1_536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('builds a safe archive filename from the url hostname', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-18T10:11:12.000Z'));

    expect(buildArchiveName('https://OpenWebUI.com/blog/community-newsletter')).toBe(
      'bug-report-openwebui-com-2026-04-18T10-11-12.000Z.zip',
    );
  });

  it('falls back to a generic host segment for invalid urls', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-18T10:11:12.000Z'));

    expect(buildArchiveName('not-a-url')).toBe(
      'bug-report-session-2026-04-18T10-11-12.000Z.zip',
    );
  });
});
