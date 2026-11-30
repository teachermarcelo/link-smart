import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart2,
  BarChart3,
  Calendar,
  Check,
  Clock,
  Copy,
  Edit3,
  Globe,
  Link2,
  MapPin,
  Monitor,
  MousePointerClick,
  QrCode,
  Search,
  Trash2,
} from 'lucide-react';
import type { Category, ClickEvent, ShortLink, UserProfile } from '../types/index.ts';
import {
  getEffectiveDisplayUrl,
  getEffectiveShortUrl,
  getLinkStatus,
  getPreferredShortProvider,
  isLegacyFakeDomain,
} from '../shared/validation.ts';
import { provisionShortAliasOnServer } from '../lib/api.ts';
import { deleteShortLink, saveLinkShortUrl } from '../lib/firestoreService.ts';
import { LinkCreator } from './LinkCreator.tsx';

interface DashboardViewProps {
  profile: UserProfile;
  links: ShortLink[];
  categories: Category[];
  clicks: ClickEvent[];
  theme: 'light' | 'dark';
  globalSearch?: string;
  focusCreatorNonce?: number;
  onEdit: (link: ShortLink) => void;
  onOpenQr: (link: ShortLink) => void;
  onOpenStats: (link: ShortLink) => void;
  onNavigateLinks: () => void;
}

const DEVICE_COLORS: Record<string, string> = {
  Celular: '#a855f7',
  Computador: '#38bdf8',
  Tablet: '#fb923c',
  Outros: '#94a3b8',
};

const TILE_GRADIENTS = [
  'from-purple-600 to-fuchsia-500',
  'from-blue-600 to-cyan-500',
  'from-emerald-500 to-teal-500',
  'from-orange-500 to-amber-500',
  'from-rose-500 to-pink-500',
];

function formatTableDate(createdAt: unknown): string {
  if (!createdAt) return 'Hoje';
  const seconds = (createdAt as { seconds?: number })?.seconds;
  if (typeof seconds === 'number') {
    return new Date(seconds * 1000).toLocaleDateString('pt-BR');
  }
  if (typeof createdAt === 'string') {
    const parsed = Date.parse(createdAt);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toLocaleDateString('pt-BR');
    }
  }
  return 'Hoje';
}

function getCountryBadge(country: string): { code: string; bg: string } {
  const lower = country.toLowerCase();
  if (lower.includes('brasil') || lower === 'br') return { code: 'BR', bg: 'bg-emerald-600' };
  if (lower.includes('estados unidos') || lower === 'us' || lower.includes('usa')) return { code: 'US', bg: 'bg-blue-600' };
  if (lower.includes('portugal') || lower === 'pt') return { code: 'PT', bg: 'bg-rose-600' };
  if (lower.includes('espanha') || lower === 'es') return { code: 'ES', bg: 'bg-amber-600' };
  return { code: 'GL', bg: 'bg-purple-600' };
}

export function DashboardView({
  profile,
  links,
  categories,
  clicks,
  theme,
  globalSearch = '',
  focusCreatorNonce,
  onEdit,
  onOpenQr,
  onOpenStats,
  onNavigateLinks,
}: DashboardViewProps) {
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);
  const [tableSearch, setTableSearch] = useState('');
  const [tableCategory, setTableCategory] = useState('all');
  const [tableSort, setTableSort] = useState<'newest' | 'clicks' | 'alpha'>('newest');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const metrics = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    let activeCount = 0;
    let expiredCount = 0;
    let sumLinkClicks = 0;

    for (const l of links) {
      const status = getLinkStatus(l);
      if (status === 'active') activeCount += 1;
      if (status === 'expired') expiredCount += 1;
      sumLinkClicks += l.totalClicks || 0;
    }

    let clicksToday = 0;
    for (const c of clicks) {
      const ts = Date.parse(c.clickedAt);
      if (!Number.isNaN(ts) && ts >= startOfToday) {
        clicksToday += 1;
      }
    }

    const totalClicks = Math.max(sumLinkClicks, clicks.length);

    return {
      totalLinks: links.length,
      totalClicks,
      clicksToday,
      activeCount,
      expiredCount,
    };
  }, [links, clicks]);

  // Range-filtered clicks for charts
  const rangedClicks = useMemo(() => {
    const cutoff = Date.now() - rangeDays * 24 * 60 * 60 * 1000;
    return clicks.filter((c) => {
      const ts = Date.parse(c.clickedAt);
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }, [clicks, rangeDays]);

  const timeSeriesData = useMemo(() => {
    const buckets = new Map<string, number>();
    const now = new Date();
    const keys: { key: string; label: string }[] = [];

    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      buckets.set(key, 0);
      keys.push({ key, label });
    }

    for (const c of rangedClicks) {
      const dayKey = c.clickedAt.slice(0, 10);
      if (buckets.has(dayKey)) {
        buckets.set(dayKey, (buckets.get(dayKey) || 0) + 1);
      }
    }

    return keys.map(({ key, label }) => ({
      date: label,
      cliques: buckets.get(key) || 0,
    }));
  }, [rangedClicks, rangeDays]);

  // Device breakdown (Celular / Computador / Tablet)
  const deviceBreakdown = useMemo(() => {
    const counts = { Celular: 0, Computador: 0, Tablet: 0 };
    for (const c of clicks) {
      if (c.device === 'Mobile') counts.Celular += 1;
      else if (c.device === 'Tablet') counts.Tablet += 1;
      else counts.Computador += 1;
    }
    const total = counts.Celular + counts.Computador + counts.Tablet;
    return (['Celular', 'Computador', 'Tablet'] as const).map((name) => ({
      name,
      value: counts[name],
      pct: total > 0 ? Math.round((counts[name] / total) * 100) : 0,
      color: DEVICE_COLORS[name],
    }));
  }, [clicks]);

  const hasDeviceData = deviceBreakdown.some((d) => d.value > 0);
  const donutData = hasDeviceData
    ? deviceBreakdown.filter((d) => d.value > 0)
    : [{ name: 'Sem acessos', value: 1, color: theme === 'dark' ? '#36236e' : '#e2e8f0' }];

  // Country origin breakdown
  const countryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of clicks) {
      const raw = (c.country || 'Brasil').replace(/\s*\(Aproximado\)/i, '').trim() || 'Outros';
      map.set(raw, (map.get(raw) || 0) + 1);
    }
    const total = clicks.length;
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, value]) => ({
        name,
        value,
        pct: total > 0 ? Math.round((value / total) * 100) : 0,
      }));
  }, [clicks]);

  // Filtered table links (combines global header search + inline table search)
  const filteredLinks = useMemo(() => {
    const combinedQuery = (tableSearch || globalSearch).trim().toLowerCase();
    const list = links.filter((link) => {
      if (tableCategory !== 'all' && link.categoryId !== tableCategory) return false;
      if (combinedQuery) {
        const catName = categoryMap.get(link.categoryId)?.name || '';
        const hay = `${link.title} ${link.slug} ${link.originalUrl} ${link.shortUrl || ''} ${catName}`.toLowerCase();
        if (!hay.includes(combinedQuery)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (tableSort === 'clicks') return (b.totalClicks || 0) - (a.totalClicks || 0);
      if (tableSort === 'alpha') return (a.title || a.slug).localeCompare(b.title || b.slug, 'pt-BR');
      const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return bSec - aSec;
    });

    return list;
  }, [links, tableSearch, globalSearch, tableCategory, tableSort, categoryMap]);

  const handleCopy = async (link: ShortLink) => {
    let url = getEffectiveShortUrl(link, profile.customDomain);
    if (!link.shortUrl || isLegacyFakeDomain(link.shortUrl)) {
      const res = await provisionShortAliasOnServer({
        slug: link.slug,
        provider: getPreferredShortProvider(profile.customDomain),
      });
      if (res?.shortUrl) {
        url = res.shortUrl;
        void saveLinkShortUrl(link.id, res.shortUrl);
      }
    }
    await navigator.clipboard.writeText(url);
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleDelete = async (link: ShortLink) => {
    setDeletingId(link.id);
    try {
      await deleteShortLink(link);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const gridColor = theme === 'dark' ? 'rgba(167, 139, 250, 0.14)' : '#e2e8f0';
  const tickColor = theme === 'dark' ? '#c4b5fd' : '#64748b';

  const kpiCards = [
    {
      label: 'Links Criados',
      value: metrics.totalLinks,
      icon: Link2,
      iconBg: 'from-[#9333ea] to-[#c026d3]',
      iconShadow: 'shadow-purple-500/35',
    },
    {
      label: 'Total de Cliques',
      value: metrics.totalClicks,
      icon: MousePointerClick,
      iconBg: 'from-[#10b981] to-[#22c55e]',
      iconShadow: 'shadow-emerald-500/35',
    },
    {
      label: 'Cliques Hoje',
      value: metrics.clicksToday,
      icon: Calendar,
      iconBg: 'from-[#2563eb] to-[#3b82f6]',
      iconShadow: 'shadow-blue-500/35',
    },
    {
      label: 'Links Ativos',
      value: metrics.activeCount,
      icon: BarChart2,
      iconBg: 'from-[#f59e0b] to-[#ea580c]',
      iconShadow: 'shadow-amber-500/35',
    },
    {
      label: 'Links Expirados',
      value: metrics.expiredCount,
      icon: Clock,
      iconBg: 'from-[#e11d48] to-[#f43f5e]',
      iconShadow: 'shadow-rose-500/35',
    },
  ];

  const firstName = profile.displayName?.trim() || 'Usuário';

  return (
    <div className="space-y-5">
      {/* Row 1: Greeting + Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
            Olá, {firstName}!
          </h1>
          <p className="text-sm text-slate-600 dark:text-purple-200/80 mt-0.5">
            Gerencie seus links, acompanhe os cliques e potencialize suas campanhas.
          </p>
        </div>

        <div className="shrink-0">
          <div className="inline-flex items-center gap-2 px-3 py-2 bg-white dark:bg-[#23154b] border border-purple-200 dark:border-purple-400/25 rounded-xl shadow-xs">
            <Calendar className="w-4 h-4 text-purple-600 dark:text-purple-300 shrink-0" />
            <select
              aria-label="Período de análise"
              value={rangeDays}
              onChange={(e) => setRangeDays(Number(e.target.value) as 7 | 14 | 30)}
              className="text-xs font-semibold bg-transparent text-slate-800 dark:text-purple-100 focus:outline-none cursor-pointer"
            >
              <option value={7} className="bg-white dark:bg-[#1c123f]">Últimos 7 dias</option>
              <option value={14} className="bg-white dark:bg-[#1c123f]">Últimos 14 dias</option>
              <option value={30} className="bg-white dark:bg-[#1c123f]">Últimos 30 dias</option>
            </select>
          </div>
        </div>
      </div>

      {/* Row 2: 5 Vibrant KPI Cards with Colored Icon Squares */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="surface-float surface-float-interactive border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-4 flex items-center gap-3.5"
            >
              <div
                className={`w-11 h-11 rounded-xl bg-gradient-to-br ${kpi.iconBg} ${kpi.iconShadow} shadow-lg flex items-center justify-center text-white shrink-0`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-purple-200/75 truncate">
                  {kpi.label}
                </div>
                <div className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-tight mt-0.5">
                  {kpi.value.toLocaleString('pt-BR')}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Row 3: Split Criar Novo Link + Generated Link Spotlight */}
      <LinkCreator
        profile={profile}
        categories={categories}
        currentLinkCount={links.length}
        latestLink={links[0] || null}
        focusNonce={focusCreatorNonce}
        onEdit={onEdit}
        onOpenQr={onOpenQr}
      />

      {/* Row 4: 3-Card Analytics Row (Clicks Line/Area + Device Donut + Origin Countries) */}
      <div className="grid lg:grid-cols-12 gap-5 items-stretch">
        {/* Card 1: Cliques nos últimos X dias */}
        <section className="lg:col-span-5 surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="w-4 h-4 text-purple-600 dark:text-purple-300" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Cliques nos últimos {rangeDays} dias
            </h3>
          </div>

          <div className="h-[190px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeSeriesData} margin={{ top: 10, right: 12, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="royalClicksFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#d946ef" stopOpacity={0.55} />
                    <stop offset="55%" stopColor="#9333ea" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#7c3aed" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: tickColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: tickColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: theme === 'dark' ? '#1c1142' : '#ffffff',
                    borderColor: theme === 'dark' ? 'rgba(192,132,252,0.35)' : '#e2e8f0',
                    borderRadius: 12,
                    fontSize: 12,
                    color: theme === 'dark' ? '#f5f3ff' : '#0f172a',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cliques"
                  name="Cliques"
                  stroke="#e879f9"
                  strokeWidth={2.5}
                  fill="url(#royalClicksFill)"
                  dot={{ r: 3.5, fill: '#f5d0fe', stroke: '#c026d3', strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: '#ffffff', stroke: '#e879f9', strokeWidth: 2.5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Card 2: Acessos por Dispositivo (Donut with centered total) */}
        <section className="lg:col-span-4 surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center gap-2 mb-4">
            <Monitor className="w-4 h-4 text-purple-600 dark:text-purple-300" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Acessos por Dispositivo
            </h3>
          </div>

          <div className="flex-1 flex items-center gap-4">
            <div className="relative w-[144px] h-[144px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={45}
                    outerRadius={64}
                    paddingAngle={hasDeviceData ? 3 : 0}
                    stroke="none"
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  {hasDeviceData && (
                    <Tooltip
                      contentStyle={{
                        backgroundColor: theme === 'dark' ? '#1c1142' : '#ffffff',
                        borderColor: theme === 'dark' ? 'rgba(192,132,252,0.35)' : '#e2e8f0',
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white leading-none">
                  {metrics.totalClicks.toLocaleString('pt-BR')}
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-purple-200/75 mt-0.5">
                  Cliques
                </span>
              </div>
            </div>

            <div className="flex-1 space-y-3 min-w-0">
              {deviceBreakdown.map((item) => (
                <div key={item.name} className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 text-slate-700 dark:text-purple-100/90 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.name}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {item.pct}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Card 3: Origem dos Acessos */}
        <section className="lg:col-span-3 surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center gap-2 mb-4">
            <MapPin className="w-4 h-4 text-purple-600 dark:text-purple-300" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Origem dos Acessos
            </h3>
          </div>

          {countryBreakdown.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
              <Globe className="w-6 h-6 text-purple-400/60 mb-2" />
              <p className="text-xs text-slate-500 dark:text-purple-200/70">
                Abra um link curto para registrar a origem geográfica dos acessos.
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-center divide-y divide-purple-200/60 dark:divide-purple-400/15">
              {countryBreakdown.map((loc) => {
                const badge = getCountryBadge(loc.name);
                return (
                  <div key={loc.name} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-5 rounded-md ${badge.bg} text-white text-[10px] font-bold font-mono flex items-center justify-center shrink-0`}
                      >
                        {badge.code}
                      </span>
                      <span className="text-slate-800 dark:text-purple-100 font-medium truncate">
                        {loc.name}
                      </span>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                      {loc.pct}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Row 5: Meus Links Full-Width Table with High-Contrast Light Data Surface (Matching Mockup) */}
      <section className="surface-float border border-purple-200/80 dark:border-purple-400/25 rounded-2xl overflow-hidden">
        {/* Royal-Violet Table Header & Inline Filters */}
        <div className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-purple-200/80 dark:border-purple-400/20">
          <div className="flex items-center gap-2.5">
            <Link2 className="w-4 h-4 text-purple-600 dark:text-purple-300 -rotate-45" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Meus Links ({filteredLinks.length})
            </h3>
            {links.length > 0 && (
              <button
                type="button"
                onClick={onNavigateLinks}
                className="text-xs font-semibold text-purple-600 dark:text-purple-300 hover:underline ml-1 whitespace-nowrap"
              >
                Gerenciar todos
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-purple-300/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Buscar link..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-purple-50 dark:bg-[#2a1c58]/90 border border-purple-200 dark:border-purple-400/25 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/55 focus:outline-none focus:border-purple-400"
              />
            </div>

            <select
              aria-label="Filtrar por categoria"
              value={tableCategory}
              onChange={(e) => setTableCategory(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-purple-50 dark:bg-[#2a1c58]/90 border border-purple-200 dark:border-purple-400/25 rounded-xl text-slate-800 dark:text-purple-100 focus:outline-none focus:border-purple-400"
            >
              <option value="all" className="bg-white dark:bg-[#1c123f]">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id} className="bg-white dark:bg-[#1c123f]">
                  {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Ordenar links"
              value={tableSort}
              onChange={(e) => setTableSort(e.target.value as 'newest' | 'clicks' | 'alpha')}
              className="px-3 py-1.5 text-xs font-medium bg-purple-50 dark:bg-[#2a1c58]/90 border border-purple-200 dark:border-purple-400/25 rounded-xl text-slate-800 dark:text-purple-100 focus:outline-none focus:border-purple-400"
            >
              <option value="newest" className="bg-white dark:bg-[#1c123f]">Mais recentes</option>
              <option value="clicks" className="bg-white dark:bg-[#1c123f]">Mais clicados</option>
              <option value="alpha" className="bg-white dark:bg-[#1c123f]">Nome A-Z</option>
            </select>
          </div>
        </div>

        {/* High-Contrast Light Table Surface (Matching the Crisp White Data Grid in User's Mockup) */}
        <div className="overflow-x-auto bg-white text-slate-900">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#f4f1ff] dark:bg-[#24174c] text-slate-600 dark:text-purple-200/85 text-xs border-b border-purple-200/80 dark:border-purple-400/20">
                <th className="py-3 px-5 font-semibold whitespace-nowrap">Nome do Link</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Link Curto</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">URL de Destino</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Cliques</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Criado em</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Status</th>
                <th className="py-3 px-5 font-semibold text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 text-sm">
              {filteredLinks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-5 text-center text-sm text-slate-500">
                    {links.length === 0
                      ? 'Nenhum link criado ainda. Utilize o painel "Criar Novo Link" acima para gerar seu primeiro link curto.'
                      : 'Nenhum link corresponde à busca ou categoria selecionada.'}
                  </td>
                </tr>
              ) : (
                filteredLinks.slice(0, 12).map((link, idx) => {
                  const status = getLinkStatus(link);
                  const cat = categoryMap.get(link.categoryId);
                  const shortFull = getEffectiveShortUrl(link, profile.customDomain);
                  const shortDisplay = getEffectiveDisplayUrl(link, profile.customDomain);
                  const tileGrad = TILE_GRADIENTS[idx % TILE_GRADIENTS.length];
                  const initials = (link.title || link.slug).slice(0, 2).toUpperCase();

                  return (
                    <tr key={link.id} className="hover:bg-purple-50/70 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3 min-w-[180px]">
                          <div
                            className={`w-9 h-9 rounded-xl bg-gradient-to-br ${tileGrad} text-white font-bold text-xs flex items-center justify-center shadow-xs shrink-0`}
                          >
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate max-w-[200px]">
                              {link.title || link.slug}
                            </div>
                            <div className="text-xs text-slate-500 truncate max-w-[200px]">
                              {cat ? cat.name : `/${link.slug}`}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#f3efff] border border-purple-200/80 max-w-[260px]">
                          <a
                            href={shortFull}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-xs font-bold text-indigo-700 hover:text-purple-700 hover:underline truncate"
                          >
                            {shortDisplay}
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleCopy(link)}
                            className="text-indigo-600 hover:text-purple-800 shrink-0"
                            title="Copiar link curto"
                            aria-label={`Copiar ${shortDisplay}`}
                          >
                            {copiedId === link.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 max-w-[220px]">
                        <div className="text-xs text-slate-600 truncate" title={link.originalUrl}>
                          {link.originalUrl}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                        {(link.totalClicks || 0).toLocaleString('pt-BR')}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatTableDate(link.createdAt)}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-bold ${
                            status === 'active'
                              ? 'text-emerald-600'
                              : status === 'inactive'
                                ? 'text-amber-600'
                                : 'text-rose-600'
                          }`}
                        >
                          {status === 'active'
                            ? 'Ativo'
                            : status === 'inactive'
                              ? 'Pausado'
                              : 'Expirado'}
                        </span>
                      </td>

                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {confirmDeleteId === link.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === link.id}
                              onClick={() => void handleDelete(link)}
                              className="px-2.5 py-1 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenStats(link)}
                              className="w-8 h-8 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 inline-flex items-center justify-center transition-colors"
                              title="Estatísticas"
                              aria-label="Ver estatísticas"
                            >
                              <BarChart3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEdit(link)}
                              className="w-8 h-8 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/80 inline-flex items-center justify-center transition-colors"
                              title="Editar"
                              aria-label="Editar link"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenQr(link)}
                              className="w-8 h-8 rounded-lg bg-fuchsia-50 hover:bg-fuchsia-100 text-fuchsia-700 border border-fuchsia-200/80 inline-flex items-center justify-center transition-colors"
                              title="QR Code"
                              aria-label="Gerar QR Code"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(link.id)}
                              className="w-8 h-8 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 inline-flex items-center justify-center transition-colors"
                              title="Excluir"
                              aria-label="Excluir link"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
