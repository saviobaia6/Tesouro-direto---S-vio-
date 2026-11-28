import { logEvent } from "../logger.ts";

export interface RetryFetchOptions {
  timeoutMs?: number;
  maxRetries?: number;
  headers?: Record<string, string>;
  method?: string;
}

export async function fetchWithRetry(
  url: string,
  moduleName: string,
  options: RetryFetchOptions = {}
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxRetries = options.maxRetries ?? 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: options.method ?? "GET",
        signal: controller.signal,
        headers: {
          "User-Agent": "SavioCDI/2.0 (fontes-oficiais-brasil)",
          ...(options.headers ?? {}),
        },
      });
      if (!res.ok) {
        if (res.status >= 500 && attempt < maxRetries) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res;
      }
      return res;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) {
        const delayMs = 350 * Math.pow(2, attempt);
        logEvent("warn", moduleName, `Tentativa ${attempt + 1} falhou; repetindo em ${delayMs}ms`, {
          url,
          error: lastError.message,
        });
        await new Promise((r) => setTimeout(r, delayMs));
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error(`Falha ao consultar ${url}`);
}
