export interface ParsedApiResponse<T = any> {
  ok: boolean;
  status: number;
  isHtmlFallback: boolean;
  data: T | null;
  errorMessage?: string;
}

export async function parseApiJson<T = any>(
  res: Response,
  fallbackError = 'Unexpected server response.'
): Promise<ParsedApiResponse<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      isHtmlFallback: false,
      data: null,
      errorMessage: fallbackError,
    };
  }

  const trimmed = rawText.trimStart();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.toLowerCase().startsWith('<!doctype') ||
    trimmed.toLowerCase().startsWith('<html') ||
    trimmed.startsWith('<');

  if (looksLikeHtml) {
    return {
      ok: false,
      status: res.status,
      isHtmlFallback: true,
      data: null,
      errorMessage:
        'Backend API is warming up or returned an HTML page instead of JSON. Please retry in a moment.',
    };
  }

  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      isHtmlFallback: false,
      data: null,
      errorMessage: res.ok ? undefined : fallbackError,
    };
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in (parsed as any) && typeof (parsed as any).error === 'string'
        ? (parsed as any).error
        : undefined;
    return {
      ok: res.ok,
      status: res.status,
      isHtmlFallback: false,
      data: parsed,
      errorMessage: res.ok ? undefined : errMsg || fallbackError,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      isHtmlFallback: false,
      data: null,
      errorMessage: fallbackError,
    };
  }
}

export async function parseApiJsonOrThrow<T = any>(
  res: Response,
  fallbackError = 'Request failed.'
): Promise<T> {
  const parsed = await parseApiJson<T>(res, fallbackError);
  if (!parsed.ok || parsed.data === null) {
    throw new Error(parsed.errorMessage || fallbackError);
  }
  return parsed.data;
}
