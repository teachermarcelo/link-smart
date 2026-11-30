import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  generateId,
  PLAN_QUOTAS,
  validateOriginalUrl,
  validateSlug,
  validateWebhookUrl,
} from '../shared/validation.ts';
import type {
  AuditLog,
  Category,
  ClickEvent,
  PlanTier,
  PublicLinkRoute,
  ShortLink,
  UserProfile,
  WebhookConfig,
  WebhookEventType,
} from '../types/index.ts';
import {
  hashPasswordOnServer,
  provisionShortAliasOnServer,
  syncLinkToServerCache,
} from './api.ts';

const ADMIN_EMAIL = 'marcellospropaganda@gmail.com';

export async function ensureUserProfile(firebaseUser: User): Promise<UserProfile> {
  const path = `users/${firebaseUser.uid}`;
  const ref = doc(db, 'users', firebaseUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const isBootstrappedAdmin =
      firebaseUser.email?.toLowerCase() === ADMIN_EMAIL && firebaseUser.emailVerified;

    const newProfile: UserProfile = {
      uid: firebaseUser.uid,
      email: (firebaseUser.email || 'usuario@linksmart.app').slice(0, 254),
      displayName: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Usuário').slice(0, 120),
      photoURL: (firebaseUser.photoURL || '').slice(0, 500),
      role: isBootstrappedAdmin ? 'admin' : 'user',
      plan: isBootstrappedAdmin ? 'enterprise' : 'free',
      customDomain: '',
      lgpdConsentAt: new Date().toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileSettings(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'customDomain' | 'plan' | 'lgpdConsentAt'>>
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof updates.displayName === 'string') {
      clean.displayName = updates.displayName.trim().slice(0, 120);
    }
    if (typeof updates.customDomain === 'string') {
      clean.customDomain = updates.customDomain.trim().replace(/\/+$/, '').slice(0, 120);
    }
    if (updates.plan && (['free', 'pro', 'enterprise'] as PlanTier[]).includes(updates.plan)) {
      clean.plan = updates.plan;
    }
    if (typeof updates.lgpdConsentAt === 'string') {
      clean.lgpdConsentAt = updates.lgpdConsentAt.slice(0, 64);
    }
    await updateDoc(ref, clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): () => void {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export function subscribeUserLinks(
  uid: string,
  onData: (links: ShortLink[]) => void
): () => void {
  const path = 'links';
  const q = query(collection(db, path), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as ShortLink);
      items.sort((a, b) => {
        const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
        const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
        return bSec - aSec;
      });
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeUserCategories(
  uid: string,
  onData: (categories: Category[]) => void
): () => void {
  const path = 'categories';
  const q = query(collection(db, path), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as Category);
      items.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeUserClicks(
  uid: string,
  onData: (clicks: ClickEvent[]) => void
): () => void {
  const path = 'clicks';
  const q = query(collection(db, path), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as ClickEvent);
      items.sort((a, b) => b.clickedAt.localeCompare(a.clickedAt));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeUserWebhooks(
  uid: string,
  onData: (webhooks: WebhookConfig[]) => void
): () => void {
  const path = 'webhooks';
  const q = query(collection(db, path), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as WebhookConfig);
      items.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeUserAuditLogs(
  uid: string,
  onData: (logs: AuditLog[]) => void
): () => void {
  const path = 'audit_logs';
  const q = query(collection(db, path), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as AuditLog);
      items.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function isSlugTakenInFirestore(slug: string): Promise<boolean> {
  const path = `public_links/${slug}`;
  try {
    const snap = await getDoc(doc(db, 'public_links', slug));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface CreateLinkInput {
  ownerId: string;
  plan: PlanTier;
  currentLinkCount: number;
  originalUrl: string;
  slug: string;
  title?: string;
  description?: string;
  categoryId?: string;
  expiresAt?: string;
  password?: string;
  qrForeground?: string;
  qrBackground?: string;
  preferredProvider?: 'is.gd' | 'da.gd';
}

export async function createShortLink(input: CreateLinkInput): Promise<ShortLink> {
  const quota = PLAN_QUOTAS[input.plan];
  if (input.currentLinkCount >= quota.maxLinks) {
    throw new Error(
      `Limite do plano ${quota.name} atingido (${quota.maxLinks} links). Faça upgrade em Configurações para criar mais links.`
    );
  }

  const urlCheck = validateOriginalUrl(input.originalUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    throw new Error(urlCheck.error || 'URL inválida.');
  }

  const slugCheck = validateSlug(input.slug);
  if (!slugCheck.valid) {
    throw new Error(slugCheck.error || 'Nome personalizado inválido.');
  }

  const taken = await isSlugTakenInFirestore(slugCheck.slug);
  if (taken) {
    throw new Error(`O nome "${slugCheck.slug}" já está em uso. Escolha outro nome.`);
  }

  let hasPassword = false;
  let passwordHash = '';
  if (input.password && input.password.trim().length > 0) {
    passwordHash = await hashPasswordOnServer(input.password.trim());
    hasPassword = true;
  }

  const linkId = generateId('lnk');
  const nowTs = serverTimestamp();

  const aliasResult = await provisionShortAliasOnServer({
    slug: slugCheck.slug,
    provider: input.preferredProvider || 'is.gd',
  });
  const resolvedShortUrl = (aliasResult?.shortUrl || '').slice(0, 256);

  const linkDoc: ShortLink = {
    id: linkId,
    ownerId: input.ownerId,
    slug: slugCheck.slug,
    originalUrl: urlCheck.normalized.slice(0, 2048),
    title: (input.title?.trim() || slugCheck.slug).slice(0, 140),
    description: (input.description?.trim() || '').slice(0, 500),
    categoryId: (input.categoryId || '').slice(0, 128),
    isActive: true,
    expiresAt: (input.expiresAt || '').slice(0, 64),
    hasPassword,
    passwordHash,
    totalClicks: 0,
    lastClickedAt: '',
    qrForeground: (input.qrForeground || '#0F172A').slice(0, 20),
    qrBackground: (input.qrBackground || '#FFFFFF').slice(0, 20),
    ...(resolvedShortUrl ? { shortUrl: resolvedShortUrl } : {}),
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  const publicRoute: PublicLinkRoute = {
    slug: linkDoc.slug,
    linkId: linkDoc.id,
    ownerId: linkDoc.ownerId,
    originalUrl: linkDoc.originalUrl,
    isActive: linkDoc.isActive,
    expiresAt: linkDoc.expiresAt,
    hasPassword: linkDoc.hasPassword,
    passwordHash: linkDoc.passwordHash,
    updatedAt: nowTs,
  };

  const auditId = generateId('log');
  const auditDoc: AuditLog = {
    id: auditId,
    ownerId: input.ownerId,
    action: 'link.created',
    resourceId: linkId,
    slug: linkDoc.slug,
    statusCode: 201,
    latencyMs: 1,
    cacheStatus: 'ORIGIN',
    details: `Link /${linkDoc.slug} criado → ${linkDoc.originalUrl.slice(0, 120)}`,
    occurredAt: new Date().toISOString(),
    createdAt: nowTs,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'links', linkId), linkDoc);
    batch.set(doc(db, 'public_links', linkDoc.slug), publicRoute);
    batch.set(doc(db, 'audit_logs', auditId), auditDoc);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `links/${linkId}`);
  }

  await syncLinkToServerCache({
    action: 'upsert',
    route: { ...publicRoute, updatedAt: new Date().toISOString() },
    event: 'link.created',
  });

  return linkDoc;
}

export interface UpdateLinkInput {
  existing: ShortLink;
  originalUrl: string;
  slug: string;
  title: string;
  description: string;
  categoryId: string;
  isActive: boolean;
  expiresAt: string;
  passwordMode: 'keep' | 'set' | 'remove';
  newPassword?: string;
  qrForeground?: string;
  qrBackground?: string;
  preferredProvider?: 'is.gd' | 'da.gd';
}

export async function updateShortLink(input: UpdateLinkInput): Promise<void> {
  const urlCheck = validateOriginalUrl(input.originalUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    throw new Error(urlCheck.error || 'URL inválida.');
  }

  const slugCheck = validateSlug(input.slug);
  if (!slugCheck.valid) {
    throw new Error(slugCheck.error || 'Nome personalizado inválido.');
  }

  const slugChanged = slugCheck.slug !== input.existing.slug;
  if (slugChanged) {
    const taken = await isSlugTakenInFirestore(slugCheck.slug);
    if (taken) {
      throw new Error(`O nome "${slugCheck.slug}" já está ocupado. Escolha outro.`);
    }
  }

  let hasPassword = input.existing.hasPassword;
  let passwordHash = input.existing.passwordHash;
  if (input.passwordMode === 'remove') {
    hasPassword = false;
    passwordHash = '';
  } else if (input.passwordMode === 'set' && input.newPassword?.trim()) {
    passwordHash = await hashPasswordOnServer(input.newPassword.trim());
    hasPassword = true;
  }

  const nowTs = serverTimestamp();
  const nextPublicRoute: PublicLinkRoute = {
    slug: slugCheck.slug,
    linkId: input.existing.id,
    ownerId: input.existing.ownerId,
    originalUrl: urlCheck.normalized.slice(0, 2048),
    isActive: input.isActive,
    expiresAt: (input.expiresAt || '').slice(0, 64),
    hasPassword,
    passwordHash,
    updatedAt: nowTs,
  };

  const auditId = generateId('log');
  const auditDoc: AuditLog = {
    id: auditId,
    ownerId: input.existing.ownerId,
    action: 'link.updated',
    resourceId: input.existing.id,
    slug: slugCheck.slug,
    statusCode: 200,
    latencyMs: 1,
    cacheStatus: 'ORIGIN',
    details: slugChanged
      ? `Slug alterado de /${input.existing.slug} para /${slugCheck.slug}`
      : `Link /${slugCheck.slug} atualizado (${input.isActive ? 'Ativo' : 'Pausado'})`,
    occurredAt: new Date().toISOString(),
    createdAt: nowTs,
  };

  let nextShortUrl = input.existing.shortUrl || '';
  if (slugChanged || !nextShortUrl) {
    const aliasResult = await provisionShortAliasOnServer({
      slug: slugCheck.slug,
      provider: input.preferredProvider || 'is.gd',
      forceRegenerate: slugChanged,
    });
    if (aliasResult?.shortUrl) {
      nextShortUrl = aliasResult.shortUrl.slice(0, 256);
    }
  }

  try {
    const batch = writeBatch(db);
    const linkUpdatePayload: Record<string, unknown> = {
      slug: slugCheck.slug,
      originalUrl: urlCheck.normalized.slice(0, 2048),
      title: (input.title.trim() || slugCheck.slug).slice(0, 140),
      description: input.description.trim().slice(0, 500),
      categoryId: (input.categoryId || '').slice(0, 128),
      isActive: input.isActive,
      expiresAt: (input.expiresAt || '').slice(0, 64),
      hasPassword,
      passwordHash,
      qrForeground: (input.qrForeground || input.existing.qrForeground || '#0F172A').slice(0, 20),
      qrBackground: (input.qrBackground || input.existing.qrBackground || '#FFFFFF').slice(0, 20),
      updatedAt: nowTs,
    };
    if (nextShortUrl) {
      linkUpdatePayload.shortUrl = nextShortUrl;
    }
    batch.update(doc(db, 'links', input.existing.id), linkUpdatePayload);

    if (slugChanged) {
      batch.delete(doc(db, 'public_links', input.existing.slug));
      batch.set(doc(db, 'public_links', slugCheck.slug), nextPublicRoute);
    } else {
      batch.update(doc(db, 'public_links', slugCheck.slug), {
        originalUrl: nextPublicRoute.originalUrl,
        isActive: nextPublicRoute.isActive,
        expiresAt: nextPublicRoute.expiresAt,
        hasPassword: nextPublicRoute.hasPassword,
        passwordHash: nextPublicRoute.passwordHash,
        updatedAt: nowTs,
      });
    }

    batch.set(doc(db, 'audit_logs', auditId), auditDoc);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `links/${input.existing.id}`);
  }

  await syncLinkToServerCache({
    action: 'upsert',
    previousSlug: slugChanged ? input.existing.slug : undefined,
    route: { ...nextPublicRoute, updatedAt: new Date().toISOString() },
    event: 'link.updated',
  });
}

export async function saveLinkShortUrl(linkId: string, shortUrl: string): Promise<void> {
  const clean = shortUrl.trim().slice(0, 256);
  if (!clean || !/^https?:\/\//i.test(clean)) return;
  const path = `links/${linkId}`;
  try {
    await updateDoc(doc(db, 'links', linkId), {
      shortUrl: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleShortLinkActive(link: ShortLink): Promise<void> {
  await updateShortLink({
    existing: link,
    originalUrl: link.originalUrl,
    slug: link.slug,
    title: link.title,
    description: link.description,
    categoryId: link.categoryId,
    isActive: !link.isActive,
    expiresAt: link.expiresAt,
    passwordMode: 'keep',
    qrForeground: link.qrForeground,
    qrBackground: link.qrBackground,
  });
}

export async function deleteShortLink(link: ShortLink): Promise<void> {
  const nowTs = serverTimestamp();
  const auditId = generateId('log');
  const auditDoc: AuditLog = {
    id: auditId,
    ownerId: link.ownerId,
    action: 'link.deleted',
    resourceId: link.id,
    slug: link.slug,
    statusCode: 200,
    latencyMs: 1,
    cacheStatus: 'ORIGIN',
    details: `Link /${link.slug} excluído permanentemente`,
    occurredAt: new Date().toISOString(),
    createdAt: nowTs,
  };

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'links', link.id));
    batch.delete(doc(db, 'public_links', link.slug));
    batch.set(doc(db, 'audit_logs', auditId), auditDoc);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `links/${link.id}`);
  }

  await syncLinkToServerCache({
    action: 'delete',
    route: {
      slug: link.slug,
      linkId: link.id,
      ownerId: link.ownerId,
      originalUrl: link.originalUrl,
      isActive: false,
      expiresAt: '',
      hasPassword: false,
      passwordHash: '',
    },
    event: 'link.deleted',
  });
}

export async function createCategory(params: {
  ownerId: string;
  plan: PlanTier;
  currentCount: number;
  name: string;
  color: string;
  description: string;
}): Promise<Category> {
  const quota = PLAN_QUOTAS[params.plan];
  if (params.currentCount >= quota.maxCategories) {
    throw new Error(`Limite de categorias do plano ${quota.name} atingido (${quota.maxCategories}).`);
  }
  const cleanName = params.name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Informe um nome para a categoria.');
  const cleanColor = /^#[0-9a-fA-F]{3,8}$/.test(params.color) ? params.color : '#2563EB';
  const id = generateId('cat');
  const nowTs = serverTimestamp();
  const cat: Category = {
    id,
    ownerId: params.ownerId,
    name: cleanName,
    color: cleanColor,
    description: params.description.trim().slice(0, 200),
    createdAt: nowTs,
    updatedAt: nowTs,
  };
  try {
    await setDoc(doc(db, 'categories', id), cat);
    return cat;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `categories/${id}`);
  }
}

export async function deleteCategory(categoryId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `categories/${categoryId}`);
  }
}

export async function createWebhook(params: {
  ownerId: string;
  plan: PlanTier;
  currentCount: number;
  name: string;
  url: string;
  secret: string;
  events: WebhookEventType[];
}): Promise<WebhookConfig> {
  const quota = PLAN_QUOTAS[params.plan];
  if (params.currentCount >= quota.maxWebhooks) {
    throw new Error(`Limite de webhooks do plano ${quota.name} atingido (${quota.maxWebhooks}).`);
  }
  const urlCheck = validateWebhookUrl(params.url);
  if (!urlCheck.valid || !urlCheck.normalized) {
    throw new Error(urlCheck.error || 'URL do webhook inválida.');
  }
  const cleanName = params.name.trim().slice(0, 80);
  if (!cleanName) throw new Error('Informe um nome para o webhook.');
  if (params.events.length === 0) {
    throw new Error('Selecione ao menos um evento para acionar o webhook.');
  }

  const id = generateId('wh');
  const nowTs = serverTimestamp();
  const webhook: WebhookConfig = {
    id,
    ownerId: params.ownerId,
    name: cleanName,
    url: urlCheck.normalized.slice(0, 500),
    secret: params.secret.trim().slice(0, 128),
    events: params.events.slice(0, 10),
    isActive: true,
    lastTriggeredAt: '',
    lastStatusCode: 0,
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  try {
    await setDoc(doc(db, 'webhooks', id), webhook);
    return webhook;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `webhooks/${id}`);
  }
}

export async function toggleWebhookActive(webhook: WebhookConfig): Promise<void> {
  try {
    await updateDoc(doc(db, 'webhooks', webhook.id), {
      isActive: !webhook.isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `webhooks/${webhook.id}`);
  }
}

export async function updateWebhookDeliveryStatus(
  webhookId: string,
  statusCode: number,
  triggeredAt: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'webhooks', webhookId), {
      lastStatusCode: statusCode,
      lastTriggeredAt: triggeredAt.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `webhooks/${webhookId}`);
  }
}

export async function deleteWebhook(webhookId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'webhooks', webhookId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `webhooks/${webhookId}`);
  }
}

export async function persistServerTelemetryToFirestore(
  ownerId: string,
  links: ShortLink[],
  pendingClicks: ClickEvent[],
  pendingLogs: AuditLog[]
): Promise<{ ackClickIds: string[]; ackLogIds: string[] }> {
  const ackClickIds: string[] = [];
  const ackLogIds: string[] = [];
  if (pendingClicks.length === 0 && pendingLogs.length === 0) {
    return { ackClickIds, ackLogIds };
  }

  const nowTs = serverTimestamp();
  const batch = writeBatch(db);
  const linkMap = new Map(links.map((l) => [l.id, l]));
  const clicksByLink = new Map<string, { count: number; lastClickedAt: string }>();

  for (const click of pendingClicks.slice(0, 120)) {
    if (click.ownerId !== ownerId) continue;
    const cleanClick: ClickEvent = {
      id: click.id.slice(0, 128),
      linkId: click.linkId.slice(0, 128),
      slug: click.slug.slice(0, 64),
      ownerId,
      clickedAt: click.clickedAt.slice(0, 64),
      country: click.country.slice(0, 64),
      city: click.city.slice(0, 80),
      device: click.device.slice(0, 32),
      browser: click.browser.slice(0, 48),
      os: click.os.slice(0, 48),
      referrer: click.referrer.slice(0, 256),
      latencyMs: Math.max(0, Math.min(60000, Math.round(click.latencyMs))),
      cacheStatus: click.cacheStatus,
      statusCode: Math.max(100, Math.min(599, Math.round(click.statusCode))),
      createdAt: nowTs,
    };
    batch.set(doc(db, 'clicks', cleanClick.id), cleanClick);
    ackClickIds.push(cleanClick.id);

    const prev = clicksByLink.get(cleanClick.linkId);
    clicksByLink.set(cleanClick.linkId, {
      count: (prev?.count || 0) + 1,
      lastClickedAt:
        !prev || cleanClick.clickedAt > prev.lastClickedAt
          ? cleanClick.clickedAt
          : prev.lastClickedAt,
    });
  }

  for (const [linkId, delta] of clicksByLink.entries()) {
    const existingLink = linkMap.get(linkId);
    if (!existingLink) continue;
    batch.update(doc(db, 'links', linkId), {
      totalClicks: (existingLink.totalClicks || 0) + delta.count,
      lastClickedAt: delta.lastClickedAt,
      updatedAt: nowTs,
    });
  }

  for (const log of pendingLogs.slice(0, 120)) {
    if (log.ownerId !== ownerId) continue;
    const cleanLog: AuditLog = {
      id: log.id.slice(0, 128),
      ownerId,
      action: log.action.slice(0, 64),
      resourceId: log.resourceId.slice(0, 128),
      slug: log.slug.slice(0, 64),
      statusCode: Math.max(0, Math.min(599, Math.round(log.statusCode))),
      latencyMs: Math.max(0, Math.min(60000, Math.round(log.latencyMs))),
      cacheStatus: log.cacheStatus.slice(0, 16),
      details: log.details.slice(0, 500),
      occurredAt: log.occurredAt.slice(0, 64),
      createdAt: nowTs,
    };
    batch.set(doc(db, 'audit_logs', cleanLog.id), cleanLog);
    ackLogIds.push(cleanLog.id);
  }

  try {
    await batch.commit();
    return { ackClickIds, ackLogIds };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'clicks/audit_logs');
  }
}

export async function recordExportAuditLog(ownerId: string, details: string): Promise<void> {
  const id = generateId('log');
  const docData: AuditLog = {
    id,
    ownerId,
    action: 'export.csv',
    resourceId: ownerId,
    slug: '',
    statusCode: 200,
    latencyMs: 1,
    cacheStatus: 'ORIGIN',
    details: details.slice(0, 500),
    occurredAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'audit_logs', id), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_logs/${id}`);
  }
}
