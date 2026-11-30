import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Crown,
  FolderOpen,
  Home,
  Link2,
  LogOut,
  Menu,
  Moon,
  Plus,
  QrCode,
  Rocket,
  Search,
  Settings,
  Sun,
  Webhook,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase.ts';
import {
  ensureUserProfile,
  persistServerTelemetryToFirestore,
  saveLinkShortUrl,
  subscribeUserAuditLogs,
  subscribeUserCategories,
  subscribeUserClicks,
  subscribeUserLinks,
  subscribeUserProfile,
  subscribeUserWebhooks,
  updateUserProfileSettings,
} from './lib/firestoreService.ts';
import {
  acknowledgeServerAnalytics,
  fetchPendingServerAnalytics,
  provisionShortAliasOnServer,
  syncWebhooksToServer,
} from './lib/api.ts';
import {
  getPreferredShortProvider,
  isLegacyFakeDomain,
  PLAN_QUOTAS,
} from './shared/validation.ts';
import type {
  AppView,
  AuditLog,
  Category,
  ClickEvent,
  PerformanceSnapshot,
  ShortLink,
  UserProfile,
  WebhookConfig,
  WebhookDeliveryRecord,
} from './types/index.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { PasswordUnlockGate } from './components/PasswordUnlockGate.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { LinksLibraryView } from './components/LinksLibraryView.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { QrStudioView } from './components/QrStudioView.tsx';
import { WebhooksView } from './components/WebhooksView.tsx';
import { LogsPerformanceView } from './components/LogsPerformanceView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { EditLinkModal } from './components/EditLinkModal.tsx';

type NavEntry = {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  view: AppView;
  accentIconClass?: string;
  action?: 'focus-creator' | 'open-categories' | 'open-plans';
};

const NAV_ITEMS: NavEntry[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Home, view: 'dashboard' },
  { id: 'links', label: 'Meus Links', icon: Link2, view: 'links' },
  { id: 'create', label: 'Criar Link', icon: Plus, view: 'dashboard', action: 'focus-creator' },
  { id: 'categories', label: 'Categorias', icon: FolderOpen, view: 'links', action: 'open-categories' },
  { id: 'qr', label: 'QR Codes', icon: QrCode, view: 'qr' },
  { id: 'analytics', label: 'Relatórios', icon: BarChart3, view: 'analytics' },
  { id: 'webhooks', label: 'Automações', icon: Webhook, view: 'webhooks' },
  { id: 'logs', label: 'Logs & Auditoria', icon: Activity, view: 'logs' },
  { id: 'plans', label: 'Planos e Assinatura', icon: Crown, view: 'settings', accentIconClass: 'text-amber-400', action: 'open-plans' },
  { id: 'settings', label: 'Configurações', icon: Settings, view: 'settings' },
];

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'dark';
    const saved = window.localStorage.getItem('linksmart-theme-v2');
    if (saved === 'dark' || saved === 'light') return saved;
    return 'dark';
  });

  const [unlockSlug] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('unlock') || '').trim().toLowerCase();
  });

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [links, setLinks] = useState<ShortLink[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [clicks, setClicks] = useState<ClickEvent[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookConfig[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDeliveryRecord[]>([]);
  const [performance, setPerformance] = useState<PerformanceSnapshot>({
    cacheBackend: 'MEMORY',
    cacheHits: 0,
    cacheMisses: 0,
    cacheHitRate: 100,
    avgLatencyMs: 3,
    p95LatencyMs: 7,
    totalRedirectsServed: 0,
  });

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [activeNavId, setActiveNavId] = useState<string>('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');
  const [creatorFocusNonce, setCreatorFocusNonce] = useState(0);
  const [openCategoriesNonce, setOpenCategoriesNonce] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<ShortLink | null>(null);
  const [analyticsLinkId, setAnalyticsLinkId] = useState<string>('all');
  const [qrLinkId, setQrLinkId] = useState<string>('');
  const [avatarError, setAvatarError] = useState(false);

  const linksRef = useRef<ShortLink[]>([]);
  linksRef.current = links;
  const syncingRef = useRef(false);
  const hydratedLinkIdsRef = useRef<Set<string>>(new Set());

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('linksmart-theme-v2', theme);
  }, [theme]);

  // Listen to Firebase Auth state
  useEffect(() => {
    if (unlockSlug) return;
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAvatarError(false);
      if (user) {
        try {
          const ensured = await ensureUserProfile(user);
          setProfile(ensured);
        } catch {
          // ErrorBoundary / Firestore handler logs details
        }
      } else {
        setProfile(null);
        setLinks([]);
        setCategories([]);
        setClicks([]);
        setWebhooks([]);
        setAuditLogs([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [unlockSlug]);

  // Subscribe to all user-scoped Firestore collections when authenticated
  useEffect(() => {
    if (!authUser) return;
    const uid = authUser.uid;
    const unsubs = [
      subscribeUserProfile(uid, (p) => {
        if (p) setProfile(p);
      }),
      subscribeUserLinks(uid, setLinks),
      subscribeUserCategories(uid, setCategories),
      subscribeUserClicks(uid, setClicks),
      subscribeUserWebhooks(uid, setWebhooks),
      subscribeUserAuditLogs(uid, setAuditLogs),
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [authUser]);

  // Mirror user's active webhooks to Express runtime dispatcher for real-time link.clicked triggers
  useEffect(() => {
    if (!authUser) return;
    void syncWebhooksToServer(webhooks);
  }, [authUser, webhooks]);

  // Migrate any legacy unregistered customDomain preset to active is.gd
  useEffect(() => {
    if (!authUser || !profile) return;
    if (profile.customDomain && isLegacyFakeDomain(profile.customDomain)) {
      void updateUserProfileSettings(profile.uid, { customDomain: 'is.gd' });
    }
  }, [authUser, profile]);

  // Automatically provision real working short URLs for existing links missing a valid shortUrl
  useEffect(() => {
    if (!authUser || !profile || links.length === 0) return;
    const provider = getPreferredShortProvider(profile.customDomain);
    const missing = links.filter(
      (l) =>
        (!l.shortUrl || isLegacyFakeDomain(l.shortUrl)) &&
        !hydratedLinkIdsRef.current.has(l.id)
    );
    if (missing.length === 0) return;

    for (const l of missing) {
      hydratedLinkIdsRef.current.add(l.id);
    }

    let cancelled = false;
    void (async () => {
      for (const link of missing) {
        if (cancelled) break;
        const result = await provisionShortAliasOnServer({
          slug: link.slug,
          provider,
        });
        if (!cancelled && result?.shortUrl && !isLegacyFakeDomain(result.shortUrl)) {
          try {
            await saveLinkShortUrl(link.id, result.shortUrl);
          } catch {
            // Non-blocking background hydration
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authUser, profile, links]);

  // Sync server-recorded redirect clicks & performance telemetry into Firestore
  const syncServerTelemetry = useCallback(async () => {
    if (!authUser || syncingRef.current) return;
    syncingRef.current = true;
    try {
      const payload = await fetchPendingServerAnalytics();
      if (!payload) return;
      setPerformance(payload.performance);
      if (payload.webhookDeliveries.length > 0) {
        setWebhookDeliveries(payload.webhookDeliveries);
      }
      if (payload.pendingClicks.length > 0 || payload.pendingAuditLogs.length > 0) {
        const { ackClickIds, ackLogIds } = await persistServerTelemetryToFirestore(
          authUser.uid,
          linksRef.current,
          payload.pendingClicks,
          payload.pendingAuditLogs
        );
        await acknowledgeServerAnalytics(ackClickIds, ackLogIds);
      }
    } finally {
      syncingRef.current = false;
    }
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;
    void syncServerTelemetry();
    const interval = setInterval(() => {
      void syncServerTelemetry();
    }, 6000);
    const onFocus = () => {
      void syncServerTelemetry();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [authUser, syncServerTelemetry]);

  // Standalone Password Unlock Gate for protected short links
  if (unlockSlug) {
    return <PasswordUnlockGate slug={unlockSlug} />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#120b29] flex items-center justify-center">
        <div className="text-sm font-medium text-purple-200/80">
          Carregando LINK SMART...
        </div>
      </div>
    );
  }

  if (!authUser || !profile) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />
    );
  }

  const currentQuota = PLAN_QUOTAS[profile.plan];
  const userInitials = (profile.displayName || profile.email || 'LS')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const handleNavClick = (item: NavEntry) => {
    setActiveNavId(item.id);
    setActiveView(item.view);
    setMobileMenuOpen(false);
    if (item.action === 'focus-creator') {
      setCreatorFocusNonce((n) => n + 1);
    } else if (item.action === 'open-categories') {
      setOpenCategoriesNonce((n) => n + 1);
    }
  };

  const handleOpenQr = (link: ShortLink) => {
    setQrLinkId(link.id);
    setActiveNavId('qr');
    setActiveView('qr');
  };

  const handleOpenStats = (link: ShortLink) => {
    setAnalyticsLinkId(link.id);
    setActiveNavId('analytics');
    setActiveView('analytics');
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const renderBrandLockup = () => (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#a855f7] via-[#c026d3] to-[#7c3aed] flex items-center justify-center shadow-lg shadow-fuchsia-500/35 shrink-0">
        <Link2 className="w-5 h-5 text-white -rotate-45 stroke-[2.5]" />
      </div>
      <div className="leading-none">
        <div className="text-lg font-extrabold tracking-tight whitespace-nowrap">
          <span className="text-slate-900 dark:text-white">LINK </span>
          <span className="bg-gradient-to-r from-[#a855f7] to-[#e879f9] bg-clip-text text-transparent">
            SMART
          </span>
        </div>
        <div className="text-[10px] font-medium text-slate-500 dark:text-purple-300/70 mt-0.5 whitespace-nowrap">
          Encurtador e Gerenciador
        </div>
      </div>
    </div>
  );

  const renderPlanCard = () => (
    <div className="p-3.5 rounded-2xl bg-gradient-to-br from-purple-100/90 to-fuchsia-100/80 dark:from-[#2b185e] dark:to-[#1d1142] border border-purple-200 dark:border-purple-400/25 shadow-lg">
      <div className="flex items-start gap-2.5 mb-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff9f0a] via-[#f43f5e] to-[#a855f7] flex items-center justify-center text-white shadow-md shrink-0">
          <Rocket className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
            Plano {currentQuota.name}
          </div>
          <div className="text-[11px] text-slate-600 dark:text-purple-200/75 leading-snug mt-0.5">
            {links.length}/{currentQuota.maxLinks.toLocaleString('pt-BR')} links ativos e estatísticas completas.
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          setActiveNavId('plans');
          setActiveView('settings');
          setMobileMenuOpen(false);
        }}
        className="w-full py-2 px-3 text-xs font-bold text-white nav-active-royal hover:opacity-95 rounded-xl transition-all whitespace-nowrap"
      >
        Gerenciar Plano
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f4f1ff] dark:bg-[#120b29] text-slate-900 dark:text-[#f5f3ff] flex relative overflow-x-clip">
      {/* Subtle Cosmic Violet Ambient Glow */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="animate-float-slow absolute -top-32 left-1/4 w-[520px] h-[520px] rounded-full bg-purple-400/20 dark:bg-purple-600/20 blur-3xl" />
        <div className="animate-float-reverse absolute top-1/3 -right-28 w-[440px] h-[440px] rounded-full bg-fuchsia-400/15 dark:bg-fuchsia-600/15 blur-3xl" />
        <div className="animate-float-slow absolute -bottom-36 left-1/3 w-[480px] h-[480px] rounded-full bg-indigo-400/15 dark:bg-indigo-600/18 blur-3xl" />
      </div>

      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-[248px] shrink-0 bg-white/90 dark:bg-[#170e33]/95 backdrop-blur-xl border-r border-purple-200/80 dark:border-purple-400/15 sticky top-0 h-screen z-20">
        <div className="h-[72px] px-5 flex items-center">
          {renderBrandLockup()}
        </div>

        <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNavId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-[13.5px] font-semibold rounded-xl transition-all whitespace-nowrap ${
                  isActive
                    ? 'nav-active-royal text-white'
                    : 'text-slate-600 dark:text-purple-100/80 hover:bg-purple-100/70 dark:hover:bg-white/8 hover:text-purple-900 dark:hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${!isActive && item.accentIconClass ? item.accentIconClass : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 space-y-2.5">
          {renderPlanCard()}
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0a0518]/75 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#170e33] h-full flex flex-col border-r border-purple-200 dark:border-purple-400/20 z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-purple-200/70 dark:border-purple-400/15">
              {renderBrandLockup()}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-500 dark:text-purple-200"
                aria-label="Fechar menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeNavId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold rounded-xl ${
                      isActive
                        ? 'nav-active-royal text-white'
                        : 'text-slate-600 dark:text-purple-100/80'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${!isActive && item.accentIconClass ? item.accentIconClass : ''}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3.5 border-t border-purple-200/70 dark:border-purple-400/15 space-y-3">
              {renderPlanCard()}
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-2 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-xl"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair da conta
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        {/* Top Bar matching reference mockup: Search + Theme Toggle + User Profile */}
        <header className="h-[68px] px-4 sm:px-7 bg-white/80 dark:bg-[#170e33]/75 backdrop-blur-xl border-b border-purple-200/70 dark:border-purple-400/15 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 flex-1 max-w-xl min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1 text-slate-600 dark:text-purple-200 rounded-xl hover:bg-purple-500/10"
              aria-label="Abrir navegação"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 dark:text-purple-300/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Buscar links, categorias ou campanhas..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-purple-50/80 dark:bg-[#271b52]/85 border border-purple-200 dark:border-purple-400/20 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/55 focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-400 transition-all"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="p-2 text-purple-700 dark:text-amber-300 bg-purple-100/80 dark:bg-[#271b52] hover:bg-purple-200/70 dark:hover:bg-[#322368] border border-purple-200 dark:border-purple-400/20 rounded-xl transition-colors"
              aria-label="Alternar tema claro e escuro"
              title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveNavId('settings');
                setActiveView('settings');
              }}
              className="flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-full bg-purple-100/70 dark:bg-[#271b52]/80 hover:bg-purple-200/60 dark:hover:bg-[#322368] border border-purple-200/80 dark:border-purple-400/20 transition-colors"
            >
              {profile.photoURL && !avatarError ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="w-8 h-8 rounded-full object-cover ring-2 ring-purple-400/50"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-500 to-fuchsia-500 text-white text-xs font-bold flex items-center justify-center">
                  {userInitials || 'LS'}
                </div>
              )}
              <span className="hidden sm:inline text-sm font-semibold text-slate-900 dark:text-white max-w-[160px] truncate">
                {profile.displayName}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="p-2 text-slate-500 dark:text-purple-200/75 hover:text-rose-500 dark:hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-colors"
              title="Sair da conta"
              aria-label="Sair da conta"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-7 py-5 sm:py-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeView === 'dashboard' && (
                <DashboardView
                  profile={profile}
                  links={links}
                  categories={categories}
                  clicks={clicks}
                  theme={theme}
                  globalSearch={globalSearch}
                  focusCreatorNonce={creatorFocusNonce}
                  onEdit={(link) => setEditingLink(link)}
                  onOpenQr={handleOpenQr}
                  onOpenStats={handleOpenStats}
                  onNavigateLinks={() => {
                    setActiveNavId('links');
                    setActiveView('links');
                  }}
                />
              )}

              {activeView === 'links' && (
                <LinksLibraryView
                  profile={profile}
                  links={links}
                  categories={categories}
                  initialSearch={globalSearch}
                  openCategoriesNonce={openCategoriesNonce}
                  onEdit={(link) => setEditingLink(link)}
                  onOpenQr={handleOpenQr}
                  onOpenStats={handleOpenStats}
                  onNavigateCreate={() => {
                    setActiveNavId('dashboard');
                    setActiveView('dashboard');
                    setCreatorFocusNonce((n) => n + 1);
                  }}
                />
              )}

              {activeView === 'analytics' && (
                <AnalyticsView
                  profile={profile}
                  links={links}
                  clicks={clicks}
                  selectedLinkId={analyticsLinkId}
                  onSelectLinkId={setAnalyticsLinkId}
                  theme={theme}
                />
              )}

              {activeView === 'qr' && (
                <QrStudioView
                  profile={profile}
                  links={links}
                  selectedLinkId={qrLinkId || links[0]?.id || ''}
                  onSelectLinkId={setQrLinkId}
                />
              )}

              {activeView === 'webhooks' && (
                <WebhooksView
                  profile={profile}
                  webhooks={webhooks}
                  deliveries={webhookDeliveries}
                  onDeliveryAdded={(d) => setWebhookDeliveries((prev) => [d, ...prev].slice(0, 50))}
                />
              )}

              {activeView === 'logs' && (
                <LogsPerformanceView
                  profile={profile}
                  logs={auditLogs}
                  performance={performance}
                  onRefresh={() => void syncServerTelemetry()}
                  theme={theme}
                />
              )}

              {activeView === 'settings' && (
                <SettingsView
                  profile={profile}
                  linkCount={links.length}
                  categoryCount={categories.length}
                  webhookCount={webhooks.length}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Edit Link Modal */}
      {editingLink && (
        <EditLinkModal
          link={editingLink}
          categories={categories}
          preferredProvider={getPreferredShortProvider(profile.customDomain)}
          onClose={() => setEditingLink(null)}
        />
      )}
    </div>
  );
}
