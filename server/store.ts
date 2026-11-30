import fs from 'node:fs';
import path from 'node:path';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import type {
  AuditLog,
  ClickEvent,
  PerformanceSnapshot,
  PublicLinkRoute,
  WebhookConfig,
  WebhookDeliveryRecord,
} from '../src/types/index.ts';
import { cacheService } from './cache.ts';

interface StoredShortAlias {
  shortUrl: string;
  liveUrl: string;
  provider: string;
  updatedAt: string;
}

interface RuntimeState {
  pendingClicks: ClickEvent[];
  pendingAuditLogs: AuditLog[];
  recentLogs: AuditLog[];
  recentLatencies: number[];
  totalRedirectsServed: number;
  webhooksByOwner: Record<string, WebhookConfig[]>;
  webhookDeliveries: WebhookDeliveryRecord[];
  shortAliasesBySlug: Record<string, StoredShortAlias>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'runtime-state.json');

function createEmptyState(): RuntimeState {
  return {
    pendingClicks: [],
    pendingAuditLogs: [],
    recentLogs: [],
    recentLatencies: [],
    totalRedirectsServed: 0,
    webhooksByOwner: {},
    webhookDeliveries: [],
    shortAliasesBySlug: {},
  };
}

class RuntimeAnalyticsStore {
  private state: RuntimeState;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.state = this.loadState();
  }

  private loadState(): RuntimeState {
    try {
      if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
        return createEmptyState();
      }
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<RuntimeState>;
        return {
          ...createEmptyState(),
          ...parsed,
        };
      }
    } catch {
      // Ignore corrupted runtime cache file and start clean
    }
    return createEmptyState();
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      try {
        if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) return;
        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), 'utf-8');
      } catch {
        // Non-fatal in read-only or ephemeral containers
      }
    }, 400);
  }

  public recordClick(click: ClickEvent): void {
    this.state.pendingClicks.push(click);
    if (this.state.pendingClicks.length > 2000) {
      this.state.pendingClicks = this.state.pendingClicks.slice(-2000);
    }
    this.state.totalRedirectsServed += 1;
    this.state.recentLatencies.push(click.latencyMs);
    if (this.state.recentLatencies.length > 300) {
      this.state.recentLatencies = this.state.recentLatencies.slice(-300);
    }
    this.schedulePersist();
  }

  public recordAuditLog(log: AuditLog): void {
    this.state.pendingAuditLogs.push(log);
    if (this.state.pendingAuditLogs.length > 1000) {
      this.state.pendingAuditLogs = this.state.pendingAuditLogs.slice(-1000);
    }
    this.state.recentLogs.unshift(log);
    if (this.state.recentLogs.length > 300) {
      this.state.recentLogs = this.state.recentLogs.slice(0, 300);
    }
    this.schedulePersist();
  }

  public recordWebhookDelivery(delivery: WebhookDeliveryRecord): void {
    this.state.webhookDeliveries.unshift(delivery);
    if (this.state.webhookDeliveries.length > 200) {
      this.state.webhookDeliveries = this.state.webhookDeliveries.slice(0, 200);
    }
    this.schedulePersist();
  }

  public setOwnerWebhooks(ownerId: string, webhooks: WebhookConfig[]): void {
    this.state.webhooksByOwner[ownerId] = webhooks;
    this.schedulePersist();
  }

  public getOwnerWebhooks(ownerId: string): WebhookConfig[] {
    return this.state.webhooksByOwner[ownerId] || [];
  }

  public getShortAlias(slug: string): StoredShortAlias | null {
    return this.state.shortAliasesBySlug[slug] || null;
  }

  public setShortAlias(slug: string, alias: StoredShortAlias): void {
    this.state.shortAliasesBySlug[slug] = alias;
    this.schedulePersist();
  }

  public deleteShortAlias(slug: string): void {
    if (this.state.shortAliasesBySlug[slug]) {
      delete this.state.shortAliasesBySlug[slug];
      this.schedulePersist();
    }
  }

  public getPendingForOwner(ownerId: string): {
    pendingClicks: ClickEvent[];
    pendingAuditLogs: AuditLog[];
    webhookDeliveries: WebhookDeliveryRecord[];
    performance: PerformanceSnapshot;
  } {
    const cacheStats = cacheService.getStats();
    const latencies = this.state.recentLatencies;
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((acc, v) => acc + v, 0) / latencies.length)
        : 4;
    const sorted = [...latencies].sort((a, b) => a - b);
    const p95LatencyMs =
      sorted.length > 0
        ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
        : 9;

    return {
      pendingClicks: this.state.pendingClicks.filter((c) => c.ownerId === ownerId),
      pendingAuditLogs: this.state.pendingAuditLogs.filter((l) => l.ownerId === ownerId),
      webhookDeliveries: this.state.webhookDeliveries
        .filter((d) => d.ownerId === ownerId)
        .slice(0, 50),
      performance: {
        ...cacheStats,
        avgLatencyMs,
        p95LatencyMs,
        totalRedirectsServed: this.state.totalRedirectsServed,
      },
    };
  }

  public acknowledgeForOwner(ownerId: string, clickIds: string[], logIds: string[]): void {
    const clickSet = new Set(clickIds);
    const logSet = new Set(logIds);
    this.state.pendingClicks = this.state.pendingClicks.filter(
      (c) => !(c.ownerId === ownerId && clickSet.has(c.id))
    );
    this.state.pendingAuditLogs = this.state.pendingAuditLogs.filter(
      (l) => !(l.ownerId === ownerId && logSet.has(l.id))
    );
    this.schedulePersist();
  }
}

export const runtimeStore = new RuntimeAnalyticsStore();

function parseFirestoreField(field: Record<string, unknown> | undefined): unknown {
  if (!field) return '';
  if ('stringValue' in field) return String(field.stringValue);
  if ('booleanValue' in field) return Boolean(field.booleanValue);
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  if ('timestampValue' in field) return String(field.timestampValue);
  return '';
}

export async function fetchPublicLinkFromFirestore(slug: string): Promise<PublicLinkRoute | null> {
  const projectId = firebaseConfig.projectId;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const apiKey = firebaseConfig.apiKey;
  if (!projectId || !apiKey) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/public_links/${encodeURIComponent(slug)}?key=${encodeURIComponent(apiKey)}`;
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const doc = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!doc.fields) return null;

    return {
      slug: String(parseFirestoreField(doc.fields.slug) || slug),
      linkId: String(parseFirestoreField(doc.fields.linkId) || ''),
      ownerId: String(parseFirestoreField(doc.fields.ownerId) || ''),
      originalUrl: String(parseFirestoreField(doc.fields.originalUrl) || ''),
      isActive: Boolean(parseFirestoreField(doc.fields.isActive)),
      expiresAt: String(parseFirestoreField(doc.fields.expiresAt) || ''),
      hasPassword: Boolean(parseFirestoreField(doc.fields.hasPassword)),
      passwordHash: String(parseFirestoreField(doc.fields.passwordHash) || ''),
      updatedAt: String(parseFirestoreField(doc.fields.updatedAt) || ''),
    };
  } catch {
    return null;
  }
}
