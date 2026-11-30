import { auth } from './firebase.ts';
import type {
  AuditLog,
  ClickEvent,
  PerformanceSnapshot,
  PublicLinkRoute,
  WebhookConfig,
  WebhookDeliveryRecord,
  WebhookEventType,
} from '../types/index.ts';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Usuário não autenticado.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function checkSlugAvailabilityServer(
  slug: string
): Promise<{ available: boolean; reason?: string; slug: string }> {
  const res = await fetch(`/api/public/check-slug/${encodeURIComponent(slug)}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    return { available: false, reason: err.error || 'Erro ao verificar disponibilidade.', slug };
  }
  return (await res.json()) as { available: boolean; reason?: string; slug: string };
}

export async function unlockProtectedLink(
  slug: string,
  password: string
): Promise<{ destinationUrl?: string; error?: string }> {
  const res = await fetch(`/api/public/unlock/${encodeURIComponent(slug)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = (await res.json().catch(() => ({}))) as { destinationUrl?: string; error?: string };
  if (!res.ok) {
    return { error: data.error || 'Não foi possível validar a senha.' };
  }
  return data;
}

export async function hashPasswordOnServer(password: string): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/auth/hash-password', {
    method: 'POST',
    headers,
    body: JSON.stringify({ password }),
  });
  const data = (await res.json().catch(() => ({}))) as { passwordHash?: string; error?: string };
  if (!res.ok || !data.passwordHash) {
    throw new Error(data.error || 'Não foi possível proteger a senha do link.');
  }
  return data.passwordHash;
}

export async function syncLinkToServerCache(params: {
  action: 'upsert' | 'delete';
  route: PublicLinkRoute;
  previousSlug?: string;
  event?: WebhookEventType;
}): Promise<void> {
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/cache/sync-link', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
  } catch {
    // Non-blocking cache warm-up; cold redirects resolve directly from Firestore
  }
}

export async function provisionShortAliasOnServer(params: {
  slug: string;
  provider?: 'is.gd' | 'da.gd';
  forceRegenerate?: boolean;
}): Promise<{ shortUrl: string; liveUrl: string; provider: string } | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/links/short-alias', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { shortUrl?: string; liveUrl?: string; provider?: string };
    if (!data.shortUrl) return null;
    return {
      shortUrl: data.shortUrl,
      liveUrl: data.liveUrl || '',
      provider: data.provider || 'direct',
    };
  } catch {
    return null;
  }
}

export async function syncWebhooksToServer(webhooks: WebhookConfig[]): Promise<void> {
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/webhooks/sync', {
      method: 'POST',
      headers,
      body: JSON.stringify({ webhooks }),
    });
  } catch {
    // Ignore transient network failures
  }
}

export async function testWebhookOnServer(
  webhook: WebhookConfig
): Promise<{ delivery?: WebhookDeliveryRecord; error?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/webhooks/test', {
    method: 'POST',
    headers,
    body: JSON.stringify({ webhook }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    delivery?: WebhookDeliveryRecord;
    error?: string;
  };
  if (!res.ok) {
    return { error: data.error || 'Falha ao disparar teste de webhook.' };
  }
  return data;
}

export async function fetchPendingServerAnalytics(): Promise<{
  pendingClicks: ClickEvent[];
  pendingAuditLogs: AuditLog[];
  webhookDeliveries: WebhookDeliveryRecord[];
  performance: PerformanceSnapshot;
} | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/analytics/sync', { headers });
    if (!res.ok) return null;
    return (await res.json()) as {
      pendingClicks: ClickEvent[];
      pendingAuditLogs: AuditLog[];
      webhookDeliveries: WebhookDeliveryRecord[];
      performance: PerformanceSnapshot;
    };
  } catch {
    return null;
  }
}

export async function acknowledgeServerAnalytics(clickIds: string[], logIds: string[]): Promise<void> {
  if (clickIds.length === 0 && logIds.length === 0) return;
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/analytics/ack', {
      method: 'POST',
      headers,
      body: JSON.stringify({ clickIds, logIds }),
    });
  } catch {
    // Retry next poll cycle
  }
}

export async function downloadServerCsv(
  filename: string,
  headersRow: string[],
  rows: unknown[][]
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/export/csv', {
    method: 'POST',
    headers,
    body: JSON.stringify({ filename, headers: headersRow, rows }),
  });
  if (!res.ok) {
    throw new Error('Falha ao gerar arquivo CSV.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
