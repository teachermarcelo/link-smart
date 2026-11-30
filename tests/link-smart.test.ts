import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  generateSmartSlug,
  getEffectiveDisplayUrl,
  getEffectiveShortUrl,
  getLinkStatus,
  getShortDomainHost,
  isLinkExpired,
  normalizeSlug,
  sanitizeCsvCell,
  validateOriginalUrl,
  validateSlug,
  validateWebhookUrl,
} from '../src/shared/validation.ts';
import { hashLinkPassword, verifyLinkPassword } from '../server/security.ts';
import { validateReturnedShortUrl } from '../server/shortener.ts';
import { cacheService } from '../server/cache.ts';
import { createApp } from '../server.ts';

test('URL Validation: accepts valid HTTP/HTTPS URLs and normalizes missing protocol', () => {
  const httpsRes = validateOriginalUrl('https://www.exemplo.com.br/produtos/oferta-especial');
  assert.equal(httpsRes.valid, true);
  assert.equal(httpsRes.normalized, 'https://www.exemplo.com.br/produtos/oferta-especial');

  const noProto = validateOriginalUrl('exemplo.com.br/campanha');
  assert.equal(noProto.valid, true);
  assert.equal(noProto.normalized, 'https://exemplo.com.br/campanha');
});

test('URL Validation: blocks dangerous schemes (javascript, data, vbscript, file)', () => {
  for (const bad of [
    'javascript:alert(1)',
    'JAVASCRIPT:void(0)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
  ]) {
    const res = validateOriginalUrl(bad);
    assert.equal(res.valid, false, `Expected ${bad} to be rejected`);
  }
});

test('Slug Validation: enforces allowed chars, rejects reserved names, and auto-generates safely', () => {
  assert.equal(validateSlug('oferta-anny').valid, true);
  assert.equal(validateSlug('admin').valid, false);
  assert.equal(validateSlug('api').valid, false);
  assert.equal(validateSlug('a').valid, false);
  assert.equal(validateSlug('slug com espaço').valid, false);

  assert.equal(normalizeSlug('Oferta Especial Anny!'), 'oferta-especial-anny');

  const auto = generateSmartSlug(7);
  assert.equal(validateSlug(auto).valid, true);
});

test('Webhook SSRF Guard: blocks localhost, private IPs, and cloud metadata endpoints', () => {
  for (const blocked of [
    'http://localhost:3000/hook',
    'http://127.0.0.1/hook',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.5/internal',
    'http://192.168.1.10/webhook',
    'http://172.16.0.2/hook',
  ]) {
    assert.equal(validateWebhookUrl(blocked).valid, false, `Expected SSRF target ${blocked} to fail`);
  }
  assert.equal(validateWebhookUrl('https://hooks.zapier.com/hooks/catch/123/abc').valid, true);
});

test('Password Hashing: scrypt hashes verify accurately and reject wrong passwords', () => {
  const hash = hashLinkPassword('segredo-2026');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(verifyLinkPassword('segredo-2026', hash), true);
  assert.equal(verifyLinkPassword('senha-errada', hash), false);
});

test('Link Status & Expiration & CSV Formula Sanitization', () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const future = new Date(Date.now() + 60_000).toISOString();
  assert.equal(isLinkExpired(past), true);
  assert.equal(isLinkExpired(future), false);
  assert.equal(getLinkStatus({ isActive: true, expiresAt: past }), 'expired');
  assert.equal(getLinkStatus({ isActive: false, expiresAt: future }), 'inactive');
  assert.equal(getLinkStatus({ isActive: true, expiresAt: future }), 'active');

  assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeCsvCell('normal, value'), '"normal, value"');
});

test('Real Short-Domain Guard: replaces legacy fake domains and validates allowlisted shortener URLs', () => {
  assert.equal(getShortDomainHost('lsmart.io'), 'is.gd');
  assert.equal(getShortDomainHost('lnk.sm'), 'is.gd');
  assert.equal(getShortDomainHost('da.gd'), 'da.gd');
  assert.equal(getShortDomainHost('links.minhaempresa.com.br'), 'links.minhaempresa.com.br');

  const withRealShort = getEffectiveShortUrl(
    { slug: 'codigodivino', shortUrl: 'https://is.gd/codigodivino' },
    'is.gd',
    'https://app.exemplo.com'
  );
  assert.equal(withRealShort, 'https://is.gd/codigodivino');
  assert.equal(
    getEffectiveDisplayUrl({ slug: 'codigodivino', shortUrl: 'https://is.gd/codigodivino' }, 'is.gd'),
    'is.gd/codigodivino'
  );

  // Legacy fake shortUrl must NEVER be returned; falls back to live server origin
  const legacyFallback = getEffectiveShortUrl(
    { slug: 'codigodivino', shortUrl: 'https://lsmart.io/codigodivino' },
    'lsmart.io',
    'https://app.exemplo.com'
  );
  assert.equal(legacyFallback, 'https://app.exemplo.com/codigodivino');

  // External shortener response allowlist
  assert.equal(validateReturnedShortUrl('https://is.gd/codigodivino'), 'https://is.gd/codigodivino');
  assert.equal(validateReturnedShortUrl('https://da.gd/oferta'), 'https://da.gd/oferta');
  assert.equal(validateReturnedShortUrl('http://is.gd/insecure'), null);
  assert.equal(validateReturnedShortUrl('https://evil.example/phish'), null);
  assert.equal(validateReturnedShortUrl('javascript:alert(1)'), null);
});

test('HTTP Server Integration: health, slug check, real HTTP 302 redirect, password unlock, inactive/expired 410, and auth gate', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean };
    assert.equal(health.ok, true);

    // 2. Protected routes reject unauthenticated requests
    const unauthRes = await fetch(`${baseUrl}/api/analytics/sync`);
    assert.equal(unauthRes.status, 401);
    const unauthAliasRes = await fetch(`${baseUrl}/api/links/short-alias`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'codigodivino' }),
    });
    assert.equal(unauthAliasRes.status, 401);

    // 3. Reserved slug check
    const reservedRes = await fetch(`${baseUrl}/api/public/check-slug/admin`);
    const reservedBody = (await reservedRes.json()) as { available: boolean };
    assert.equal(reservedBody.available, false);

    // 4. Prime an active link in cache & verify real HTTP 302 redirect
    await cacheService.set(
      'link:slug:oferta-anny',
      {
        slug: 'oferta-anny',
        linkId: 'lnk_test_1',
        ownerId: 'user_test_1',
        originalUrl: 'https://www.exemplo.com.br/produtos/oferta-especial',
        isActive: true,
        expiresAt: '',
        hasPassword: false,
        passwordHash: '',
      },
      120
    );

    const redirRes = await fetch(`${baseUrl}/oferta-anny`, { redirect: 'manual' });
    assert.equal(redirRes.status, 302);
    assert.equal(
      redirRes.headers.get('location'),
      'https://www.exemplo.com.br/produtos/oferta-especial'
    );

    // 5. Simulate editing destination URL & verifying updated redirect
    await cacheService.set(
      'link:slug:oferta-anny',
      {
        slug: 'oferta-anny',
        linkId: 'lnk_test_1',
        ownerId: 'user_test_1',
        originalUrl: 'https://www.exemplo.com.br/nova-oferta',
        isActive: true,
        expiresAt: '',
        hasPassword: false,
        passwordHash: '',
      },
      120
    );
    const editedRes = await fetch(`${baseUrl}/oferta-anny`, { redirect: 'manual' });
    assert.equal(editedRes.status, 302);
    assert.equal(editedRes.headers.get('location'), 'https://www.exemplo.com.br/nova-oferta');

    // 6. Inactive link returns HTTP 410
    await cacheService.set(
      'link:slug:link-pausado',
      {
        slug: 'link-pausado',
        linkId: 'lnk_test_2',
        ownerId: 'user_test_1',
        originalUrl: 'https://www.exemplo.com.br',
        isActive: false,
        expiresAt: '',
        hasPassword: false,
        passwordHash: '',
      },
      120
    );
    const pausedRes = await fetch(`${baseUrl}/link-pausado`, { redirect: 'manual' });
    assert.equal(pausedRes.status, 410);

    // 7. Expired link returns HTTP 410
    await cacheService.set(
      'link:slug:link-expirado',
      {
        slug: 'link-expirado',
        linkId: 'lnk_test_3',
        ownerId: 'user_test_1',
        originalUrl: 'https://www.exemplo.com.br',
        isActive: true,
        expiresAt: new Date(Date.now() - 10_000).toISOString(),
        hasPassword: false,
        passwordHash: '',
      },
      120
    );
    const expiredRes = await fetch(`${baseUrl}/link-expirado`, { redirect: 'manual' });
    assert.equal(expiredRes.status, 410);

    // 8. Password-protected link redirects to unlock gate and verifies password
    await cacheService.set(
      'link:slug:link-privado',
      {
        slug: 'link-privado',
        linkId: 'lnk_test_4',
        ownerId: 'user_test_1',
        originalUrl: 'https://www.exemplo.com.br/area-vip',
        isActive: true,
        expiresAt: '',
        hasPassword: true,
        passwordHash: hashLinkPassword('vip1234'),
      },
      120
    );
    const gateRes = await fetch(`${baseUrl}/link-privado`, { redirect: 'manual' });
    assert.equal(gateRes.status, 302);
    assert.equal(gateRes.headers.get('location'), '/?unlock=link-privado');

    const badPassRes = await fetch(`${baseUrl}/api/public/unlock/link-privado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badPassRes.status, 403);

    const goodPassRes = await fetch(`${baseUrl}/api/public/unlock/link-privado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'vip1234' }),
    });
    assert.equal(goodPassRes.status, 200);
    const unlocked = (await goodPassRes.json()) as { destinationUrl: string };
    assert.equal(unlocked.destinationUrl, 'https://www.exemplo.com.br/area-vip');

    // 9. Deleting from cache stops redirect
    await cacheService.del('link:slug:oferta-anny');
    const deletedRes = await fetch(`${baseUrl}/oferta-anny`, { redirect: 'manual' });
    assert.equal(deletedRes.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
