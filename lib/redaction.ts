const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'proxy-authorization',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
]);

const SENSITIVE_QUERY_KEYS = new Set([
  'api_key',
  'apikey',
  'auth',
  'key',
  'secret',
  'session',
  'token',
]);

const PREVIEW_LIMIT_BYTES = 16 * 1024;
const textEncoder = new TextEncoder();

export interface RedactedValue<T> {
  value: T;
  redactions: string[];
}

export function normalizeHeaders(
  headers?: Record<string, string | number | boolean> | Record<string, unknown> | null,
): Record<string, string> {
  if (!headers) {
    return {};
  }

  return Object.entries(headers).reduce<Record<string, string>>((accumulator, [key, value]) => {
    accumulator[key] = String(value);
    return accumulator;
  }, {});
}

export function redactHeaders(headers: Record<string, string>): RedactedValue<Record<string, string>> {
  const redacted: Record<string, string> = {};
  const redactions: string[] = [];

  for (const [key, value] of Object.entries(headers)) {
    const normalizedKey = key.toLowerCase();

    if (SENSITIVE_HEADERS.has(normalizedKey)) {
      redacted[key] = '[REDACTED]';
      redactions.push(`header:${normalizedKey}`);
      continue;
    }

    redacted[key] = value;
  }

  return { value: redacted, redactions };
}

export function redactUrl(rawUrl: string): RedactedValue<string> {
  const redactions: string[] = [];

  try {
    const url = new URL(rawUrl);

    for (const key of [...url.searchParams.keys()]) {
      if (!SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        continue;
      }

      url.searchParams.set(key, '[REDACTED]');
      redactions.push(`query:${key.toLowerCase()}`);
    }

    return { value: url.toString(), redactions };
  } catch (_error) {
    return { value: rawUrl, redactions };
  }
}

export function sanitizeTextPreview(
  preview: string | undefined,
  mimeType?: string,
): RedactedValue<string | undefined> {
  if (!preview || !isTextLikeMimeType(mimeType)) {
    return { value: undefined, redactions: [] };
  }

  const text = trimToPreviewLimit(preview);
  const redactions: string[] = [];

  const sanitized = text.replace(
    /((?:api[_-]?key|auth(?:orization)?|cookie|key|secret|session|token)\s*(?:[:=]\s*|"\s*:\s*))(?:".*?"|'[^']*'|[^&\s,}]+)/gi,
    (match, prefix) => {
      redactions.push(`body:${prefix.replace(/["\s:=]+/g, '').toLowerCase()}`);
      const rawValue = match.slice(prefix.length);
      const quote = rawValue.startsWith('"') ? '"' : rawValue.startsWith("'") ? "'" : '';
      return `${prefix}${quote}[REDACTED]${quote}`;
    },
  );

  return {
    value: sanitized,
    redactions,
  };
}

export function decodeResponseBody(body: string, isBase64Encoded: boolean): string | undefined {
  if (!body) {
    return undefined;
  }

  if (!isBase64Encoded) {
    return body;
  }

  try {
    const binary = atob(body);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch (_error) {
    return undefined;
  }
}

export function isTextLikeMimeType(mimeType?: string): boolean {
  if (!mimeType) {
    return true;
  }

  const normalized = mimeType.toLowerCase();
  return (
    normalized.startsWith('text/') ||
    normalized.includes('json') ||
    normalized.includes('xml') ||
    normalized.includes('javascript') ||
    normalized.includes('urlencoded') ||
    normalized.includes('svg')
  );
}

function trimToPreviewLimit(value: string): string {
  const bytes = textEncoder.encode(value);
  if (bytes.byteLength <= PREVIEW_LIMIT_BYTES) {
    return value;
  }

  return new TextDecoder().decode(bytes.slice(0, PREVIEW_LIMIT_BYTES));
}
