import { isPrivateOrLoopbackHost } from '../src/shared/validation.ts';

export type RealShortenerProvider = 'is.gd' | 'da.gd';

const ALLOWED_SHORTENER_HOSTS = new Set(['is.gd', 'da.gd', 'tinyurl.com']);
const REQUEST_TIMEOUT_MS = 6000;

export interface ShortAliasResult {
  shortUrl: string;
  liveUrl: string;
  provider: 'is.gd' | 'da.gd' | 'tinyurl.com' | 'direct';
}

export function validateReturnedShortUrl(candidate: string): string | null {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 256) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_SHORTENER_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    if (!parsed.pathname || parsed.pathname === '/') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url: string): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'LinkSmart/1.0',
        Accept: 'application/json, text/plain',
      },
      signal: controller.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function tryIsGd(targetUrl: string, customSlug?: string): Promise<string | null> {
  const params = new URLSearchParams({
    format: 'json',
    url: targetUrl,
  });
  if (customSlug) {
    params.set('shorturl', customSlug);
  }
  const res = await fetchWithTimeout(`https://is.gd/create.php?${params.toString()}`);
  if (!res || !res.ok) return null;
  try {
    const body = (await res.json()) as { shorturl?: string; errorcode?: number };
    if (!body.shorturl) return null;
    return validateReturnedShortUrl(body.shorturl);
  } catch {
    return null;
  }
}

async function tryDaGd(targetUrl: string, customSlug?: string): Promise<string | null> {
  const params = new URLSearchParams({ url: targetUrl });
  if (customSlug) {
    params.set('shorturl', customSlug);
  }
  const res = await fetchWithTimeout(`https://da.gd/s?${params.toString()}`);
  if (!res || !res.ok) return null;
  try {
    const text = (await res.text()).trim();
    return validateReturnedShortUrl(text);
  } catch {
    return null;
  }
}

async function tryTinyUrl(targetUrl: string): Promise<string | null> {
  const params = new URLSearchParams({ url: targetUrl });
  const res = await fetchWithTimeout(`https://tinyurl.com/api-create.php?${params.toString()}`);
  if (!res || !res.ok) return null;
  try {
    const text = (await res.text()).trim();
    return validateReturnedShortUrl(text);
  } catch {
    return null;
  }
}

function randomShortSuffix(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return chars[Math.floor(Math.random() * chars.length)] + chars[Math.floor(Math.random() * chars.length)];
}

export async function provisionRealShortUrl(
  liveTargetUrl: string,
  slug: string,
  preferredProvider: RealShortenerProvider = 'is.gd'
): Promise<ShortAliasResult> {
  try {
    const parsedTarget = new URL(liveTargetUrl);
    if (
      (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') ||
      isPrivateOrLoopbackHost(parsedTarget.hostname)
    ) {
      return { shortUrl: liveTargetUrl, liveUrl: liveTargetUrl, provider: 'direct' };
    }
  } catch {
    return { shortUrl: liveTargetUrl, liveUrl: liveTargetUrl, provider: 'direct' };
  }

  const cleanSlug = slug.trim().toLowerCase();
  const isGdAlias = cleanSlug.replace(/-/g, '_');
  const canUseCustomIsGd = /^[a-z0-9_]{5,30}$/.test(isGdAlias);
  const canUseCustomDaGd = /^[a-z0-9_-]{2,10}$/.test(cleanSlug);

  if (preferredProvider === 'da.gd') {
    if (canUseCustomDaGd) {
      const exactDaGd = await tryDaGd(liveTargetUrl, cleanSlug);
      if (exactDaGd) {
        return { shortUrl: exactDaGd, liveUrl: liveTargetUrl, provider: 'da.gd' };
      }
    }
    if (canUseCustomIsGd) {
      const exactIsGd = await tryIsGd(liveTargetUrl, isGdAlias);
      if (exactIsGd) {
        return { shortUrl: exactIsGd, liveUrl: liveTargetUrl, provider: 'is.gd' };
      }
    }
    const autoDaGd = await tryDaGd(liveTargetUrl);
    if (autoDaGd) {
      return { shortUrl: autoDaGd, liveUrl: liveTargetUrl, provider: 'da.gd' };
    }
    const autoIsGd = await tryIsGd(liveTargetUrl);
    if (autoIsGd) {
      return { shortUrl: autoIsGd, liveUrl: liveTargetUrl, provider: 'is.gd' };
    }
  } else {
    // Primary provider: is.gd (direct HTTP 301, supports up to 30 chars)
    if (canUseCustomIsGd) {
      const exactIsGd = await tryIsGd(liveTargetUrl, isGdAlias);
      if (exactIsGd) {
        return { shortUrl: exactIsGd, liveUrl: liveTargetUrl, provider: 'is.gd' };
      }
    }
    if (canUseCustomDaGd) {
      const exactDaGd = await tryDaGd(liveTargetUrl, cleanSlug);
      if (exactDaGd) {
        return { shortUrl: exactDaGd, liveUrl: liveTargetUrl, provider: 'da.gd' };
      }
    }
    if (canUseCustomIsGd) {
      const suffixedAlias = `${isGdAlias.slice(0, 26)}_${randomShortSuffix()}`;
      const suffixedIsGd = await tryIsGd(liveTargetUrl, suffixedAlias);
      if (suffixedIsGd) {
        return { shortUrl: suffixedIsGd, liveUrl: liveTargetUrl, provider: 'is.gd' };
      }
    }
    const autoIsGd = await tryIsGd(liveTargetUrl);
    if (autoIsGd) {
      return { shortUrl: autoIsGd, liveUrl: liveTargetUrl, provider: 'is.gd' };
    }
    const autoDaGd = await tryDaGd(liveTargetUrl);
    if (autoDaGd) {
      return { shortUrl: autoDaGd, liveUrl: liveTargetUrl, provider: 'da.gd' };
    }
  }

  const tiny = await tryTinyUrl(liveTargetUrl);
  if (tiny) {
    return { shortUrl: tiny, liveUrl: liveTargetUrl, provider: 'tinyurl.com' };
  }

  return { shortUrl: liveTargetUrl, liveUrl: liveTargetUrl, provider: 'direct' };
}
