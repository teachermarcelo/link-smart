import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { UAParser } from 'ua-parser-js';
import { cacheService } from './server/cache.ts';
import {
  anonymizeIpForLgpd,
  dispatchWebhook,
  hashLinkPassword,
  verifyFirebaseBearerToken,
  verifyLinkPassword,
} from './server/security.ts';
import type { VerifiedFirebaseUser } from './server/security.ts';
import { fetchPublicLinkFromFirestore, runtimeStore } from './server/store.ts';
import { provisionRealShortUrl, type RealShortenerProvider } from './server/shortener.ts';
import {
  generateId,
  isLinkExpired,
  RESERVED_SLUGS,
  sanitizeCsvCell,
  validateOriginalUrl,
  validateSlug,
  validateWebhookUrl,
} from './src/shared/validation.ts';
import type {
  AuditLog,
  CacheBackendStatus,
  ClickEvent,
  PublicLinkRoute,
  WebhookConfig,
  WebhookEventType,
} from './src/types/index.ts';

interface AuthRequest extends express.Request {
  authUser?: VerifiedFirebaseUser;
}

const PORT = Number(process.env.PORT) || 3000;
const LINK_CACHE_PREFIX = 'link:slug:';

function extractClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '0.0.0.0';
}

function parseClientMetadata(req: express.Request) {
  const uaString = req.headers['user-agent'] || '';
  const parser = new UAParser(uaString);
  const browser = parser.getBrowser().name || 'Outro';
  const os = parser.getOS().name || 'Outro';
  const deviceType = parser.getDevice().type;
  const device =
    deviceType === 'mobile'
      ? 'Mobile'
      : deviceType === 'tablet'
        ? 'Tablet'
        : /bot|crawler|spider|curl|wget/i.test(uaString)
          ? 'Bot'
          : 'Desktop';

  const country =
    String(
      req.headers['cf-ipcountry'] ||
        req.headers['x-appengine-country'] ||
        req.headers['x-vercel-ip-country'] ||
        ''
    ).trim() || 'Brasil (Aproximado)';
  const city =
    String(
      req.headers['x-appengine-city'] ||
        req.headers['x-vercel-ip-city'] ||
        req.headers['cf-ipcity'] ||
        ''
    ).trim() || 'Não informado';

  const rawRef = String(req.headers.referer || req.headers.referrer || '').trim();
  let referrer = 'Acesso Direto';
  if (rawRef) {
    try {
      const parsedRef = new URL(rawRef);
      referrer = parsedRef.hostname;
    } catch {
      referrer = rawRef.slice(0, 120);
    }
  }

  return { browser, os, device, country, city, referrer };
}

async function resolvePublicLink(slug: string): Promise<{
  route: PublicLinkRoute | null;
  source: CacheBackendStatus;
}> {
  const cached = await cacheService.get<PublicLinkRoute>(`${LINK_CACHE_PREFIX}${slug}`);
  if (cached.value) {
    return { route: cached.value, source: cached.source };
  }
  const fromOrigin = await fetchPublicLinkFromFirestore(slug);
  if (fromOrigin) {
    await cacheService.set(`${LINK_CACHE_PREFIX}${slug}`, fromOrigin, 300);
    return { route: fromOrigin, source: 'ORIGIN' };
  }
  return { route: null, source: 'ORIGIN' };
}

async function triggerOwnerWebhooks(
  ownerId: string,
  event: WebhookEventType,
  data: Record<string, unknown>
): Promise<void> {
  const webhooks = runtimeStore
    .getOwnerWebhooks(ownerId)
    .filter((wh) => wh.isActive && wh.events.includes(event));

  if (webhooks.length === 0) return;

  await Promise.all(
    webhooks.map(async (wh) => {
      const delivery = await dispatchWebhook(wh, event, data);
      runtimeStore.recordWebhookDelivery(delivery);
      runtimeStore.recordAuditLog({
        id: generateId('log'),
        ownerId,
        action: 'webhook.dispatched',
        resourceId: wh.id,
        slug: String(data.slug || ''),
        statusCode: delivery.statusCode,
        latencyMs: delivery.latencyMs,
        cacheStatus: 'ORIGIN',
        details: delivery.ok
          ? `Webhook "${wh.name}" (${event}) entregue com HTTP ${delivery.statusCode}`
          : `Falha no webhook "${wh.name}" (${event}): ${delivery.error || `HTTP ${delivery.statusCode}`}`,
        occurredAt: delivery.deliveredAt,
      });
    })
  );
}

function renderStatusHtml(title: string, message: string, code: number): string {
  const safeTitle = title.replace(/[<>&"]/g, '');
  const safeMessage = message.replace(/[<>&"]/g, '');
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — LINK SMART</title>
  <style>
    body { margin: 0; font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; min-height: 100vh; display: grid; place-items: center; padding: 24px; }
    .box { max-width: 460px; width: 100%; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 32px; }
    .code { font-family: monospace; font-size: 13px; color: #94a3b8; margin-bottom: 12px; }
    h1 { margin: 0 0 12px; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
    p { margin: 0 0 24px; font-size: 15px; line-height: 1.6; color: #cbd5e1; }
    a { display: inline-block; padding: 10px 18px; border-radius: 10px; background: #2563eb; color: #fff; text-decoration: none; font-weight: 600; font-size: 14px; }
    a:hover { background: #1d4ed8; }
  </style>
</head>
<body>
  <main class="box">
    <div class="code">HTTP ${code} · LINK SMART</div>
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    <a href="/">Ir para o LINK SMART</a>
  </main>
</body>
</html>`;
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  const requireAuth: express.RequestHandler = async (req: AuthRequest, res, next) => {
    const user = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'Não autorizado. Faça login novamente.' });
      return;
    }
    req.authUser = user;
    next();
  };

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'link-smart',
      cache: cacheService.getStats(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // Public slug availability check
  app.get('/api/public/check-slug/:slug', async (req, res) => {
    const ipHash = anonymizeIpForLgpd(extractClientIp(req));
    const rl = await cacheService.checkRateLimit(`slug-check:${ipHash}`, 120, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Muitas verificações em sequência. Aguarde alguns segundos.' });
      return;
    }

    const check = validateSlug(req.params.slug || '');
    if (!check.valid) {
      res.json({ available: false, reason: check.error, slug: check.slug });
      return;
    }

    const { route } = await resolvePublicLink(check.slug);
    if (route) {
      res.json({
        available: false,
        reason: 'Este nome já está em uso. Tente outra variação.',
        slug: check.slug,
      });
      return;
    }

    res.json({ available: true, slug: check.slug });
  });

  // Public password unlock for password-protected short links
  app.post('/api/public/unlock/:slug', async (req, res) => {
    const start = performance.now();
    const slug = (req.params.slug || '').trim().toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const ipHash = anonymizeIpForLgpd(extractClientIp(req));
    const rl = await cacheService.checkRateLimit(`unlock:${ipHash}:${slug}`, 15, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Muitas tentativas incorretas. Tente novamente em 1 minuto.' });
      return;
    }

    const slugCheck = validateSlug(slug);
    if (!slugCheck.valid) {
      res.status(404).json({ error: 'Link não encontrado.' });
      return;
    }

    const { route, source } = await resolvePublicLink(slugCheck.slug);
    if (!route) {
      res.status(404).json({ error: 'Link não encontrado.' });
      return;
    }
    if (!route.isActive) {
      res.status(410).json({ error: 'Este link foi desativado pelo criador.' });
      return;
    }
    if (isLinkExpired(route.expiresAt)) {
      res.status(410).json({ error: 'Este link expirou.' });
      return;
    }

    const urlCheck = validateOriginalUrl(route.originalUrl);
    if (!urlCheck.valid || !urlCheck.normalized) {
      res.status(400).json({ error: 'Destino inválido.' });
      return;
    }

    if (route.hasPassword) {
      if (!password || !verifyLinkPassword(password, route.passwordHash)) {
        const latencyMs = Math.max(1, Math.round(performance.now() - start));
        runtimeStore.recordAuditLog({
          id: generateId('log'),
          ownerId: route.ownerId,
          action: 'link.unlock_failed',
          resourceId: route.linkId,
          slug: route.slug,
          statusCode: 403,
          latencyMs,
          cacheStatus: source,
          details: `Tentativa de senha incorreta no link /${route.slug} (sessão ${ipHash})`,
          occurredAt: new Date().toISOString(),
        });
        res.status(403).json({ error: 'Senha incorreta. Verifique e tente novamente.' });
        return;
      }
    }

    const meta = parseClientMetadata(req);
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const nowIso = new Date().toISOString();

    const click: ClickEvent = {
      id: generateId('clk'),
      linkId: route.linkId,
      slug: route.slug,
      ownerId: route.ownerId,
      clickedAt: nowIso,
      country: meta.country,
      city: meta.city,
      device: meta.device,
      browser: meta.browser,
      os: meta.os,
      referrer: meta.referrer,
      latencyMs,
      cacheStatus: source,
      statusCode: 302,
    };
    runtimeStore.recordClick(click);
    runtimeStore.recordAuditLog({
      id: generateId('log'),
      ownerId: route.ownerId,
      action: 'link.redirect',
      resourceId: route.linkId,
      slug: route.slug,
      statusCode: 302,
      latencyMs,
      cacheStatus: source,
      details: `Acesso desbloqueado com senha · ${meta.device} / ${meta.browser} · ${meta.country}`,
      occurredAt: nowIso,
    });

    void triggerOwnerWebhooks(route.ownerId, 'link.clicked', {
      linkId: route.linkId,
      slug: route.slug,
      destinationUrl: urlCheck.normalized,
      device: meta.device,
      browser: meta.browser,
      country: meta.country,
      referrer: meta.referrer,
      unlockedWithPassword: true,
    });

    res.json({ destinationUrl: urlCheck.normalized });
  });

  // Server-side scrypt password hashing for protected links
  app.post('/api/auth/hash-password', requireAuth, async (req: AuthRequest, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 4 || password.length > 100) {
      res.status(400).json({ error: 'A senha do link deve ter entre 4 e 100 caracteres.' });
      return;
    }
    const passwordHash = hashLinkPassword(password);
    res.json({ passwordHash });
  });

  // Prime/update/invalidate Redis/Memory cache when user mutates a link + dispatch lifecycle webhooks
  app.post('/api/cache/sync-link', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.authUser!.uid;
    const rl = await cacheService.checkRateLimit(`mutate:${uid}`, 60, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Limite temporário de operações atingido. Aguarde um momento.' });
      return;
    }

    const action = req.body?.action as 'upsert' | 'delete' | undefined;
    const previousSlug = typeof req.body?.previousSlug === 'string' ? req.body.previousSlug.trim().toLowerCase() : '';
    const route = req.body?.route as PublicLinkRoute | undefined;
    const event = req.body?.event as WebhookEventType | undefined;

    if (previousSlug) {
      await cacheService.del(`${LINK_CACHE_PREFIX}${previousSlug}`);
      runtimeStore.deleteShortAlias(previousSlug);
    }

    if (action === 'delete' && route?.slug) {
      await cacheService.del(`${LINK_CACHE_PREFIX}${route.slug}`);
      runtimeStore.deleteShortAlias(route.slug);
      if (event === 'link.deleted') {
        void triggerOwnerWebhooks(uid, 'link.deleted', {
          linkId: route.linkId,
          slug: route.slug,
        });
      }
      res.json({ ok: true, cacheBackend: cacheService.backend });
      return;
    }

    if (action === 'upsert' && route) {
      const slugCheck = validateSlug(route.slug);
      const urlCheck = validateOriginalUrl(route.originalUrl);
      if (!slugCheck.valid || !urlCheck.valid || !urlCheck.normalized) {
        res.status(400).json({ error: slugCheck.error || urlCheck.error || 'Dados inválidos.' });
        return;
      }
      const normalizedRoute: PublicLinkRoute = {
        ...route,
        slug: slugCheck.slug,
        originalUrl: urlCheck.normalized,
        ownerId: uid,
      };
      await cacheService.set(`${LINK_CACHE_PREFIX}${normalizedRoute.slug}`, normalizedRoute, 300);

      if (event === 'link.created' || event === 'link.updated') {
        void triggerOwnerWebhooks(uid, event, {
          linkId: normalizedRoute.linkId,
          slug: normalizedRoute.slug,
          destinationUrl: normalizedRoute.originalUrl,
          isActive: normalizedRoute.isActive,
          hasPassword: normalizedRoute.hasPassword,
        });
      }
      res.json({ ok: true, cacheBackend: cacheService.backend });
      return;
    }

    res.status(400).json({ error: 'Ação de sincronização inválida.' });
  });

  // Provision or retrieve a real active public short URL (is.gd / da.gd) pointing to this server's /:slug redirector
  app.post('/api/links/short-alias', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.authUser!.uid;
    const rl = await cacheService.checkRateLimit(`short-alias:${uid}`, 40, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Muitas solicitações de domínio curto em sequência. Aguarde um instante.' });
      return;
    }

    const rawSlug = typeof req.body?.slug === 'string' ? req.body.slug : '';
    const slugCheck = validateSlug(rawSlug);
    if (!slugCheck.valid) {
      res.status(400).json({ error: slugCheck.error || 'Slug inválido.' });
      return;
    }

    const rawProvider = typeof req.body?.provider === 'string' ? req.body.provider.trim().toLowerCase() : 'is.gd';
    const provider: RealShortenerProvider = rawProvider === 'da.gd' ? 'da.gd' : 'is.gd';
    const forceRegenerate = Boolean(req.body?.forceRegenerate);

    const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const liveOrigin =
      forwardedHost && !forwardedHost.startsWith('localhost') && !forwardedHost.startsWith('127.0.0.1')
        ? `${forwardedProto === 'http' ? 'https' : forwardedProto}://${forwardedHost}`
        : envAppUrl || `${forwardedProto}://${forwardedHost || `127.0.0.1:${PORT}`}`;

    const liveUrl = `${liveOrigin.replace(/\/+$/, '')}/${slugCheck.slug}`;

    if (!forceRegenerate) {
      const existing = runtimeStore.getShortAlias(slugCheck.slug);
      if (existing && existing.liveUrl === liveUrl && existing.shortUrl && existing.provider === provider) {
        res.json({
          shortUrl: existing.shortUrl,
          liveUrl: existing.liveUrl,
          provider: existing.provider,
          cached: true,
        });
        return;
      }
    }

    const result = await provisionRealShortUrl(liveUrl, slugCheck.slug, provider);
    if (result.provider !== 'direct') {
      runtimeStore.setShortAlias(slugCheck.slug, {
        shortUrl: result.shortUrl,
        liveUrl: result.liveUrl,
        provider: result.provider,
        updatedAt: new Date().toISOString(),
      });
    }

    res.json({
      shortUrl: result.shortUrl,
      liveUrl: result.liveUrl,
      provider: result.provider,
      cached: false,
    });
  });

  // Sync user's webhooks to runtime dispatcher
  app.post('/api/webhooks/sync', requireAuth, (req: AuthRequest, res) => {
    const uid = req.authUser!.uid;
    const incomingList = Array.isArray(req.body?.webhooks) ? (req.body.webhooks as WebhookConfig[]) : [];
    const safeWebhooks = incomingList
      .filter((wh) => wh && wh.ownerId === uid && validateWebhookUrl(wh.url).valid)
      .slice(0, 100);
    runtimeStore.setOwnerWebhooks(uid, safeWebhooks);
    res.json({ ok: true, syncedCount: safeWebhooks.length });
  });

  // Real SSRF-protected webhook test endpoint
  app.post('/api/webhooks/test', requireAuth, async (req: AuthRequest, res) => {
    const uid = req.authUser!.uid;
    const rl = await cacheService.checkRateLimit(`wh-test:${uid}`, 20, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Limite de testes de webhook atingido. Aguarde 1 minuto.' });
      return;
    }

    const webhook = req.body?.webhook as WebhookConfig | undefined;
    if (!webhook || webhook.ownerId !== uid) {
      res.status(400).json({ error: 'Webhook inválido.' });
      return;
    }
    const urlCheck = validateWebhookUrl(webhook.url);
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }

    const delivery = await dispatchWebhook(webhook, 'link.clicked', {
      test: true,
      slug: 'exemplo-teste',
      destinationUrl: 'https://www.exemplo.com.br',
      device: 'Desktop',
      browser: 'Chrome',
      country: 'Brasil',
    });
    runtimeStore.recordWebhookDelivery(delivery);
    res.json({ delivery });
  });

  // Sync pending server clicks/logs & real-time performance stats to authenticated owner
  app.get('/api/analytics/sync', requireAuth, (req: AuthRequest, res) => {
    const uid = req.authUser!.uid;
    const payload = runtimeStore.getPendingForOwner(uid);
    res.json(payload);
  });

  // Acknowledge clicks/logs once persisted in Firestore by authenticated owner
  app.post('/api/analytics/ack', requireAuth, (req: AuthRequest, res) => {
    const uid = req.authUser!.uid;
    const clickIds = Array.isArray(req.body?.clickIds) ? req.body.clickIds.map(String) : [];
    const logIds = Array.isArray(req.body?.logIds) ? req.body.logIds.map(String) : [];
    runtimeStore.acknowledgeForOwner(uid, clickIds, logIds);
    res.json({ ok: true });
  });

  // Server-side RFC-4180 CSV export with formula-injection neutralization
  app.post('/api/export/csv', requireAuth, (req: AuthRequest, res) => {
    const headers = Array.isArray(req.body?.headers) ? req.body.headers.map(String) : [];
    const rows = Array.isArray(req.body?.rows) ? (req.body.rows as unknown[][]) : [];
    const filenameRaw = typeof req.body?.filename === 'string' ? req.body.filename : 'link-smart-export.csv';
    const safeFilename = filenameRaw.replace(/[^a-zA-Z0-9._-]/g, '_');

    const lines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rows.slice(0, 10000).map((row) => (Array.isArray(row) ? row.map(sanitizeCsvCell).join(',') : '')),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  // =========================================================================
  // REAL HTTP 302 REDIRECT ENGINE (GET /:slug)
  // =========================================================================
  app.get('/:slug', async (req, res, next) => {
    const rawSlug = (req.params.slug || '').trim();
    const lowerSlug = rawSlug.toLowerCase();

    // Skip static assets, Vite dev internals, files with extensions, or reserved app routes
    if (
      !rawSlug ||
      rawSlug.startsWith('@') ||
      rawSlug.startsWith('_') ||
      rawSlug.includes('.') ||
      RESERVED_SLUGS.has(lowerSlug)
    ) {
      next();
      return;
    }

    const slugCheck = validateSlug(lowerSlug);
    if (!slugCheck.valid) {
      next();
      return;
    }

    const start = performance.now();
    const ipHash = anonymizeIpForLgpd(extractClientIp(req));
    const rl = await cacheService.checkRateLimit(`redir:${ipHash}`, 240, 60_000);
    if (!rl.allowed) {
      res
        .status(429)
        .type('html')
        .send(
          renderStatusHtml(
            'Limite de acessos temporário',
            'Detectamos um volume incomum de requisições deste endereço. Aguarde alguns instantes e tente novamente.',
            429
          )
        );
      return;
    }

    const { route, source } = await resolvePublicLink(slugCheck.slug);
    if (!route) {
      next();
      return;
    }

    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const nowIso = new Date().toISOString();

    if (!route.isActive) {
      runtimeStore.recordAuditLog({
        id: generateId('log'),
        ownerId: route.ownerId,
        action: 'link.inactive_hit',
        resourceId: route.linkId,
        slug: route.slug,
        statusCode: 410,
        latencyMs,
        cacheStatus: source,
        details: `Tentativa de acesso ao link pausado /${route.slug}`,
        occurredAt: nowIso,
      });
      res
        .status(410)
        .type('html')
        .send(
          renderStatusHtml(
            'Link desativado',
            'Este link foi temporariamente desativado pelo proprietário no LINK SMART.',
            410
          )
        );
      return;
    }

    if (isLinkExpired(route.expiresAt)) {
      runtimeStore.recordAuditLog({
        id: generateId('log'),
        ownerId: route.ownerId,
        action: 'link.expired_hit',
        resourceId: route.linkId,
        slug: route.slug,
        statusCode: 410,
        latencyMs,
        cacheStatus: source,
        details: `Tentativa de acesso ao link expirado /${route.slug}`,
        occurredAt: nowIso,
      });
      res
        .status(410)
        .type('html')
        .send(
          renderStatusHtml(
            'Link expirado',
            'O prazo de validade definido para este link já foi encerrado.',
            410
          )
        );
      return;
    }

    const urlCheck = validateOriginalUrl(route.originalUrl);
    if (!urlCheck.valid || !urlCheck.normalized) {
      res
        .status(400)
        .type('html')
        .send(
          renderStatusHtml(
            'Destino bloqueado',
            'A URL configurada para este link foi bloqueada pelas políticas de segurança.',
            400
          )
        );
      return;
    }

    // If password protected, redirect to interactive password gate
    if (route.hasPassword) {
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, `/?unlock=${encodeURIComponent(route.slug)}`);
      return;
    }

    // Record real privacy-minimized analytics click & audit entry
    const meta = parseClientMetadata(req);
    const click: ClickEvent = {
      id: generateId('clk'),
      linkId: route.linkId,
      slug: route.slug,
      ownerId: route.ownerId,
      clickedAt: nowIso,
      country: meta.country,
      city: meta.city,
      device: meta.device,
      browser: meta.browser,
      os: meta.os,
      referrer: meta.referrer,
      latencyMs,
      cacheStatus: source,
      statusCode: 302,
    };
    runtimeStore.recordClick(click);
    runtimeStore.recordAuditLog({
      id: generateId('log'),
      ownerId: route.ownerId,
      action: 'link.redirect',
      resourceId: route.linkId,
      slug: route.slug,
      statusCode: 302,
      latencyMs,
      cacheStatus: source,
      details: `HTTP 302 → ${urlCheck.normalized.slice(0, 120)} · ${meta.device} / ${meta.browser} · ${meta.country}`,
      occurredAt: nowIso,
    });

    void triggerOwnerWebhooks(route.ownerId, 'link.clicked', {
      linkId: route.linkId,
      slug: route.slug,
      destinationUrl: urlCheck.normalized,
      device: meta.device,
      browser: meta.browser,
      os: meta.os,
      country: meta.country,
      city: meta.city,
      referrer: meta.referrer,
      latencyMs,
      cacheStatus: source,
    });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-LinkSmart-Cache', source);
    res.redirect(302, urlCheck.normalized);
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[LINK SMART] Server listening on http://0.0.0.0:${PORT} (cache: ${cacheService.backend})`);
  });
}

// Only bind port when executed directly (allows unit/integration tests to import createApp)
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  void startServer();
}
