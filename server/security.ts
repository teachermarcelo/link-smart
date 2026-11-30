import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { isPrivateOrLoopbackHost, validateWebhookUrl } from '../src/shared/validation.ts';
import type { WebhookConfig, WebhookDeliveryRecord, WebhookEventType } from '../src/types/index.ts';
import { generateId } from '../src/shared/validation.ts';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

const DAILY_IP_SALT = crypto.randomBytes(16).toString('hex');

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function verifyFirebaseBearerToken(authHeader?: string): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  try {
    const projectId = firebaseConfig.projectId;
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const emailVerified = Boolean(payload.email_verified);

    if (!uid) return null;
    return { uid, email, emailVerified };
  } catch {
    return null;
  }
}

export function hashLinkPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyLinkPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function anonymizeIpForLgpd(rawIp: string): string {
  const clean = rawIp.split(',')[0]?.trim() || 'unknown';
  return crypto
    .createHash('sha256')
    .update(`${DAILY_IP_SALT}:${clean}`)
    .digest('hex')
    .slice(0, 12);
}

export function signWebhookPayload(payloadJson: string, secret: string): string {
  if (!secret) return '';
  return `sha256=${crypto.createHmac('sha256', secret).update(payloadJson).digest('hex')}`;
}

async function assertSafeOutboundDestination(urlString: string): Promise<URL> {
  const validation = validateWebhookUrl(urlString);
  if (!validation.valid || !validation.normalized) {
    throw new Error(validation.error || 'URL de destino bloqueada por política de segurança.');
  }
  const parsed = new URL(validation.normalized);
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error('Destinos privados ou loopback não são permitidos.');
  }
  try {
    const records = await dns.lookup(parsed.hostname, { all: true });
    for (const record of records) {
      if (isPrivateOrLoopbackHost(record.address)) {
        throw new Error('O domínio resolve para um endereço IP privado ou reservado.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('privado')) {
      throw err;
    }
    // If DNS lookup fails transiently, fetch will report the network error safely.
  }
  return parsed;
}

export async function dispatchWebhook(
  webhook: WebhookConfig,
  event: WebhookEventType,
  data: Record<string, unknown>
): Promise<WebhookDeliveryRecord> {
  const start = performance.now();
  const deliveredAt = new Date().toISOString();
  const payload = {
    id: generateId('evt'),
    event,
    timestamp: deliveredAt,
    source: 'link-smart',
    data,
  };
  const payloadJson = JSON.stringify(payload);

  try {
    const safeUrl = await assertSafeOutboundDestination(webhook.url);
    const signature = signWebhookPayload(payloadJson, webhook.secret);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'LinkSmart-Webhook/1.0',
          'X-LinkSmart-Event': event,
          ...(signature ? { 'X-LinkSmart-Signature': signature } : {}),
        },
        body: payloadJson,
      });

      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      const text = (await response.text()).slice(0, 200);
      return {
        id: generateId('whd'),
        webhookId: webhook.id,
        webhookName: webhook.name,
        ownerId: webhook.ownerId,
        event,
        targetUrl: safeUrl.toString(),
        statusCode: response.status,
        ok: response.ok,
        latencyMs,
        responsePreview: text,
        deliveredAt,
      };
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return {
      id: generateId('whd'),
      webhookId: webhook.id,
      webhookName: webhook.name,
      ownerId: webhook.ownerId,
      event,
      targetUrl: webhook.url,
      statusCode: 0,
      ok: false,
      latencyMs,
      error: error instanceof Error ? error.message : 'Falha na entrega do webhook',
      deliveredAt,
    };
  }
}
