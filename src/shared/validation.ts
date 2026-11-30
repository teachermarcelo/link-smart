import type { PlanQuota, PlanTier, ShortLink } from '../types/index.ts';

export const RESERVED_SLUGS = new Set<string>([
  'api',
  'app',
  'assets',
  'src',
  'public',
  'static',
  'dashboard',
  'links',
  'link',
  'analytics',
  'stats',
  'qr',
  'qrcode',
  'webhooks',
  'webhook',
  'logs',
  'audit',
  'settings',
  'config',
  'profile',
  'account',
  'auth',
  'login',
  'logout',
  'signin',
  'signup',
  'register',
  'reset',
  'admin',
  'unlock',
  'privacy',
  'lgpd',
  'terms',
  'health',
  'status',
  'metrics',
  'docs',
  'help',
  'support',
  'billing',
  'pricing',
  'favicon',
  'robots',
  'sitemap',
  'manifest',
  's',
  'r',
  'u',
]);

export const PLAN_QUOTAS: Record<PlanTier, PlanQuota> = {
  free: {
    id: 'free',
    name: 'Starter',
    audience: 'Para criadores e projetos iniciais',
    priceMonthly: 'R$ 0/mês',
    maxLinks: 25,
    maxCategories: 5,
    maxWebhooks: 1,
    customDomain: false,
    auditRetentionDays: 14,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    audience: 'Para equipes de marketing e crescimento',
    priceMonthly: 'R$ 79/mês',
    maxLinks: 500,
    maxCategories: 30,
    maxWebhooks: 10,
    customDomain: true,
    auditRetentionDays: 90,
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    audience: 'Para operações em larga escala e automações',
    priceMonthly: 'R$ 249/mês',
    maxLinks: 10000,
    maxCategories: 200,
    maxWebhooks: 100,
    customDomain: true,
    auditRetentionDays: 365,
  },
};

export const SLUG_REGEX = /^[a-z0-9][a-z0-9\-_]{1,63}$/;
const SAFE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function validateSlug(raw: string): { valid: boolean; slug: string; error?: string } {
  const slug = raw.trim().toLowerCase();
  if (!slug) {
    return { valid: false, slug: '', error: 'Informe um nome para o link ou gere automaticamente.' };
  }
  if (slug.length < 2) {
    return { valid: false, slug, error: 'O nome personalizado precisa ter pelo menos 2 caracteres.' };
  }
  if (slug.length > 64) {
    return { valid: false, slug, error: 'O nome personalizado deve ter no máximo 64 caracteres.' };
  }
  if (!SLUG_REGEX.test(slug)) {
    return {
      valid: false,
      slug,
      error: 'Use apenas letras minúsculas, números, hífens (-) e underlines (_), começando por letra ou número.',
    };
  }
  if (RESERVED_SLUGS.has(slug)) {
    return {
      valid: false,
      slug,
      error: `O nome "${slug}" é reservado pelo sistema. Escolha outra opção.`,
    };
  }
  return { valid: true, slug };
}

export function generateSmartSlug(length = 6): string {
  let result = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * SAFE_ALPHABET.length);
    result += SAFE_ALPHABET[idx];
  }
  if (RESERVED_SLUGS.has(result)) {
    return generateSmartSlug(length + 1);
  }
  return result;
}

const DANGEROUS_SCHEMES = [
  'javascript:',
  'data:',
  'vbscript:',
  'file:',
  'blob:',
  'about:',
  'chrome:',
];

export function validateOriginalUrl(raw: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Insira a URL original de destino.' };
  }
  const lower = trimmed.toLowerCase();
  for (const scheme of DANGEROUS_SCHEMES) {
    if (lower.startsWith(scheme)) {
      return {
        valid: false,
        error: 'Esquema de URL bloqueado por segurança. Utilize apenas endereços http:// ou https://.',
      };
    }
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (candidate.length > 2048) {
    return { valid: false, error: 'A URL excede o limite máximo de 2048 caracteres.' };
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Somente protocolos HTTP e HTTPS são permitidos.' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, error: 'Informe um domínio válido (ex: https://www.exemplo.com.br).' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, error: 'URLs com credenciais embutidas não são permitidas.' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: 'URL inválida. Verifique o endereço informado.' };
  }
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv4 private, loopback, link-local, carrier-grade NAT checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 ULA / link-local
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    return true;
  }

  return false;
}

export function validateWebhookUrl(raw: string): { valid: boolean; normalized?: string; error?: string } {
  const base = validateOriginalUrl(raw);
  if (!base.valid || !base.normalized) {
    return base;
  }
  try {
    const parsed = new URL(base.normalized);
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return {
        valid: false,
        error: 'Endereços locais, privados ou de metadados de nuvem são bloqueados por segurança.',
      };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: 'URL de webhook inválida.' };
  }
}

export function isLinkExpired(expiresAt?: string): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) return false;
  return ts <= Date.now();
}

export function getLinkStatus(link: Pick<ShortLink, 'isActive' | 'expiresAt'>): 'active' | 'inactive' | 'expired' {
  if (isLinkExpired(link.expiresAt)) return 'expired';
  if (!link.isActive) return 'inactive';
  return 'active';
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export const DEFAULT_SHORT_DOMAIN = 'is.gd';
export const REAL_SHORT_DOMAIN_PROVIDERS = ['is.gd', 'da.gd'] as const;
export const SHORT_DOMAIN_PRESETS = REAL_SHORT_DOMAIN_PROVIDERS;
const LEGACY_UNREGISTERED_DOMAINS = new Set(['lsmart.io', 'lnk.sm', 'smrt.br']);

export function isLegacyFakeDomain(hostOrUrl?: string): boolean {
  if (!hostOrUrl) return false;
  const cleaned = hostOrUrl.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
  return LEGACY_UNREGISTERED_DOMAINS.has(cleaned);
}

export function isRealShortProvider(host?: string): host is 'is.gd' | 'da.gd' {
  const cleaned = (host || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return cleaned === 'is.gd' || cleaned === 'da.gd';
}

export function getShortDomainHost(customDomain?: string): string {
  const cleaned = (customDomain || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!cleaned || isLegacyFakeDomain(cleaned)) {
    return DEFAULT_SHORT_DOMAIN;
  }
  return cleaned;
}

export function getPreferredShortProvider(customDomain?: string): 'is.gd' | 'da.gd' {
  const host = getShortDomainHost(customDomain);
  return host === 'da.gd' ? 'da.gd' : 'is.gd';
}

export function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//i, '');
}

export function buildShortUrl(slug: string, customDomain?: string): string {
  const host = getShortDomainHost(customDomain);
  return `https://${host}/${slug}`;
}

export function buildDisplayShortUrl(slug: string, customDomain?: string): string {
  const host = getShortDomainHost(customDomain);
  return `${host}/${slug}`;
}

export function buildLiveRedirectUrl(slug: string, origin?: string): string {
  const base =
    origin || (typeof window !== 'undefined' ? window.location.origin : `https://${DEFAULT_SHORT_DOMAIN}`);
  return `${base.replace(/\/+$/, '')}/${slug}`;
}

/**
 * Returns the real working shareable URL for a link:
 * 1. If the user configured their own custom domain (not a real public provider or legacy fake), uses https://<customDomain>/<slug>.
 * 2. Otherwise returns the persisted real shortUrl (e.g. https://is.gd/codigodivino or https://da.gd/oferta) if valid and not a legacy fake domain.
 * 3. Falls back to the live redirect URL on this server — NEVER returns an unregistered NXDOMAIN host.
 */
export function getEffectiveShortUrl(
  link: Pick<ShortLink, 'slug' | 'shortUrl'>,
  customDomain?: string,
  origin?: string
): string {
  const host = getShortDomainHost(customDomain);
  if (!isRealShortProvider(host)) {
    return `https://${host}/${link.slug}`;
  }
  if (link.shortUrl && /^https?:\/\//i.test(link.shortUrl) && !isLegacyFakeDomain(link.shortUrl)) {
    return link.shortUrl;
  }
  return buildLiveRedirectUrl(link.slug, origin);
}

export function getEffectiveDisplayUrl(
  link: Pick<ShortLink, 'slug' | 'shortUrl'>,
  customDomain?: string,
  origin?: string
): string {
  const full = getEffectiveShortUrl(link, customDomain, origin);
  return stripProtocol(full);
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}
