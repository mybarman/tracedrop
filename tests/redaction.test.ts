import { describe, expect, it } from 'vitest';
import {
  decodeResponseBody,
  isTextLikeMimeType,
  normalizeHeaders,
  redactHeaders,
  redactUrl,
  sanitizeTextPreview,
} from '../lib/redaction';

describe('redaction helpers', () => {
  it('normalizes header values to strings', () => {
    expect(
      normalizeHeaders({
        'x-count': 2,
        enabled: true,
      }),
    ).toEqual({
      'x-count': '2',
      enabled: 'true',
    });
  });

  it('redacts sensitive headers and tracks redactions', () => {
    const result = redactHeaders({
      Authorization: 'Bearer secret',
      'content-type': 'application/json',
      Cookie: 'foo=bar',
    });

    expect(result.value).toEqual({
      Authorization: '[REDACTED]',
      'content-type': 'application/json',
      Cookie: '[REDACTED]',
    });
    expect(result.redactions).toEqual(['header:authorization', 'header:cookie']);
  });

  it('redacts sensitive query parameters', () => {
    const result = redactUrl('https://example.com?a=1&token=abc&session=xyz');

    expect(result.value).toBe('https://example.com/?a=1&token=%5BREDACTED%5D&session=%5BREDACTED%5D');
    expect(result.redactions).toEqual(['query:token', 'query:session']);
  });

  it('sanitizes secret-like text previews for text mime types', () => {
    const result = sanitizeTextPreview(
      '{"token":"abc","message":"hello","api_key":"xyz"}',
      'application/json',
    );

    expect(result.value).toContain('"token":"[REDACTED]');
    expect(result.value).toContain('"api_key":"[REDACTED]');
    expect(result.redactions).toContain('body:token');
  });

  it('returns undefined preview for binary mime types', () => {
    expect(sanitizeTextPreview('abc', 'application/octet-stream')).toEqual({
      value: undefined,
      redactions: [],
    });
  });

  it('decodes base64 response bodies', () => {
    const value = decodeResponseBody('aGVsbG8=', true);
    expect(value).toBe('hello');
  });

  it('detects text-like mime types', () => {
    expect(isTextLikeMimeType('application/json')).toBe(true);
    expect(isTextLikeMimeType('image/png')).toBe(false);
  });
});
