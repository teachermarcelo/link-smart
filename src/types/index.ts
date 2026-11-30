export type PlanTier = 'free' | 'pro' | 'enterprise';
export type UserRole = 'user' | 'admin';
export type CacheBackendStatus = 'REDIS' | 'MEMORY' | 'ORIGIN';
export type WebhookEventType = 'link.created' | 'link.updated' | 'link.deleted' | 'link.clicked';
export type AppView = 'dashboard' | 'links' | 'analytics' | 'qr' | 'webhooks' | 'logs' | 'settings';

export interface PlanQuota {
  id: PlanTier;
  name: string;
  audience: string;
  priceMonthly: string;
  maxLinks: number;
  maxCategories: number;
  maxWebhooks: number;
  customDomain: boolean;
  auditRetentionDays: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  plan: PlanTier;
  customDomain: string;
  lgpdConsentAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Category {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  description: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShortLink {
  id: string;
  ownerId: string;
  slug: string;
  originalUrl: string;
  title: string;
  description: string;
  categoryId: string;
  isActive: boolean;
  expiresAt: string;
  hasPassword: boolean;
  passwordHash: string;
  totalClicks: number;
  lastClickedAt: string;
  qrForeground: string;
  qrBackground: string;
  shortUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicLinkRoute {
  slug: string;
  linkId: string;
  ownerId: string;
  originalUrl: string;
  isActive: boolean;
  expiresAt: string;
  hasPassword: boolean;
  passwordHash: string;
  updatedAt?: unknown;
}

export interface ClickEvent {
  id: string;
  linkId: string;
  slug: string;
  ownerId: string;
  clickedAt: string;
  country: string;
  city: string;
  device: string;
  browser: string;
  os: string;
  referrer: string;
  latencyMs: number;
  cacheStatus: CacheBackendStatus;
  statusCode: number;
  createdAt?: unknown;
}

export interface WebhookConfig {
  id: string;
  ownerId: string;
  name: string;
  url: string;
  secret: string;
  events: WebhookEventType[];
  isActive: boolean;
  lastTriggeredAt: string;
  lastStatusCode: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebhookDeliveryRecord {
  id: string;
  webhookId: string;
  webhookName: string;
  ownerId: string;
  event: WebhookEventType;
  targetUrl: string;
  statusCode: number;
  ok: boolean;
  latencyMs: number;
  error?: string;
  responsePreview?: string;
  deliveredAt: string;
}

export interface AuditLog {
  id: string;
  ownerId: string;
  action: string;
  resourceId: string;
  slug: string;
  statusCode: number;
  latencyMs: number;
  cacheStatus: string;
  details: string;
  occurredAt: string;
  createdAt?: unknown;
}

export interface PerformanceSnapshot {
  cacheBackend: 'REDIS' | 'MEMORY';
  cacheHits: number;
  cacheMisses: number;
  cacheHitRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  totalRedirectsServed: number;
}
