import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, ShieldCheck } from 'lucide-react';
import type { ClickEvent, ShortLink, UserProfile } from '../types/index.ts';
import { downloadServerCsv } from '../lib/api.ts';
import { recordExportAuditLog } from '../lib/firestoreService.ts';

interface AnalyticsViewProps {
  profile: UserProfile;
  links: ShortLink[];
  clicks: ClickEvent[];
  selectedLinkId: string;
  onSelectLinkId: (linkId: string) => void;
  theme: 'light' | 'dark';
}

const CHART_COLORS = ['#A855F7', '#38BDF8', '#FB923C', '#10B981', '#F43F5E'];

export function AnalyticsView({
  profile,
  links,
  clicks,
  selectedLinkId,
  onSelectLinkId,
  theme,
}: AnalyticsViewProps) {
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30 | 365>(30);
  const [exporting, setExporting] = useState(false);

  const selectedLink = useMemo(
    () => links.find((l) => l.id === selectedLinkId) || null,
    [links, selectedLinkId]
  );

  const filteredClicks = useMemo(() => {
    const cutoff = Date.now() - rangeDays * 24 * 60 * 60 * 1000;
    return clicks.filter((c) => {
      if (selectedLinkId !== 'all' && c.linkId !== selectedLinkId) return false;
      const ts = Date.parse(c.clickedAt);
      if (!Number.isNaN(ts) && ts < cutoff) return false;
      return true;
    });
  }, [clicks, selectedLinkId, rangeDays]);

  const timeline = useMemo(() => {
    const days = rangeDays === 365 ? 30 : rangeDays;
    const now = new Date();
    const map = new Map<string, number>();
    const order: { key: string; label: string }[] = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      map.set(key, 0);
      order.push({ key, label });
    }

    for (const c of filteredClicks) {
      const dayKey = c.clickedAt.slice(0, 10);
      if (map.has(dayKey)) {
        map.set(dayKey, (map.get(dayKey) || 0) + 1);
      }
    }

    return order.map(({ key, label }) => ({
      date: label,
      cliques: map.get(key) || 0,
    }));
  }, [filteredClicks, rangeDays]);

  const countBy = (extractor: (c: ClickEvent) => string) => {
    const map = new Map<string, number>();
    for (const c of filteredClicks) {
      const key = extractor(c) || 'Não informado';
      map.set(key, (map.get(key) || 0) + 1);
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, value]) => ({ name, value }));
  };

  const referrers = useMemo(() => countBy((c) => c.referrer), [filteredClicks]);
  const devices = useMemo(() => countBy((c) => c.device), [filteredClicks]);
  const browsers = useMemo(() => countBy((c) => c.browser), [filteredClicks]);
  const locations = useMemo(
    () => countBy((c) => (c.city && c.city !== 'Não informado' ? `${c.city}, ${c.country}` : c.country)),
    [filteredClicks]
  );

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const headers = [
        'Data e Hora (ISO)',
        'Slug',
        'País',
        'Cidade Aproximada',
        'Dispositivo',
        'Navegador',
        'Sistema Operacional',
        'Origem / Referência',
        'Status HTTP',
        'Latência (ms)',
        'Cache',
      ];
      const rows = filteredClicks.map((c) => [
        c.clickedAt,
        c.slug,
        c.country,
        c.city,
        c.device,
        c.browser,
        c.os,
        c.referrer,
        c.statusCode,
        c.latencyMs,
        c.cacheStatus,
      ]);
      const scopeName = selectedLink ? selectedLink.slug : 'todos-links';
      await downloadServerCsv(
        `link-smart-analytics-${scopeName}-${new Date().toISOString().slice(0, 10)}.csv`,
        headers,
        rows
      );
      await recordExportAuditLog(
        profile.uid,
        `Exportação CSV de analytics (${scopeName}, ${filteredClicks.length} acessos)`
      );
    } finally {
      setExporting(false);
    }
  };

  const gridColor = theme === 'dark' ? 'rgba(192,132,252,0.14)' : '#e9d5ff';
  const tickColor = theme === 'dark' ? '#c4b5fd' : '#64748b';

  return (
    <div className="space-y-6">
      {/* Header & Link / Range Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {selectedLink ? `Relatório do link /${selectedLink.slug}` : 'Painel analítico global'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-purple-200/75">
            {selectedLink
              ? selectedLink.originalUrl
              : 'Análise consolidada de cliques, origens de tráfego, dispositivos e geolocalização aproximada'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedLinkId}
            onChange={(e) => onSelectLinkId(e.target.value)}
            className="px-3 py-2 text-xs font-semibold bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-800 dark:text-purple-100 rounded-xl focus:outline-none focus:border-fuchsia-400"
          >
            <option value="all" className="dark:bg-[#1e1342]">Todos os links ({links.length})</option>
            {links.map((l) => (
              <option key={l.id} value={l.id} className="dark:bg-[#1e1342]">
                /{l.slug} ({l.totalClicks || 0} cliques)
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-purple-50 dark:bg-[#190f3a]/85 border border-purple-200 dark:border-purple-400/25 rounded-xl">
            {(
              [
                { v: 7, label: '7d' },
                { v: 14, label: '14d' },
                { v: 30, label: '30d' },
                { v: 365, label: 'Tudo' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.v}
                type="button"
                onClick={() => setRangeDays(opt.v)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                  rangeDays === opt.v
                    ? 'nav-active-royal text-white'
                    : 'text-slate-600 dark:text-purple-200/75 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={exporting || filteredClicks.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 hover:bg-purple-50 dark:hover:bg-[#35246b] rounded-xl disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* Main Charts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Cliques ao longo do tempo
              </h3>
              <p className="text-xs text-slate-500 dark:text-purple-200/75">
                Total no período:{' '}
                <span className="font-mono font-semibold tabular-nums text-purple-600 dark:text-fuchsia-300">
                  {filteredClicks.length.toLocaleString('pt-BR')}
                </span>
              </p>
            </div>
          </div>
          <div className="h-[250px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeline} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="analyticsArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D946EF" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#6D28D9" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="date" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: theme === 'dark' ? '#1b113c' : '#ffffff',
                    borderColor: theme === 'dark' ? 'rgba(192,132,252,0.3)' : '#e9d5ff',
                    borderRadius: 12,
                    fontSize: 12,
                    color: theme === 'dark' ? '#f5f3ff' : '#0f172a',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cliques"
                  name="Cliques"
                  stroke="#E879F9"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#F0ABFC', stroke: '#9333EA', strokeWidth: 1.5 }}
                  fill="url(#analyticsArea)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Traffic Sources / Referrers Bar Chart */}
        <section className="lg:col-span-5 surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
            Origem de tráfego (Referência)
          </h3>
          <p className="text-xs text-slate-500 dark:text-purple-200/75 mb-5">
            Domínios e canais de onde chegam os acessos
          </p>
          {referrers.length === 0 ? (
            <div className="h-[230px] flex items-center justify-center text-xs text-slate-500 dark:text-purple-200/70">
              Abra e teste um link curto para registrar as origens de acesso.
            </div>
          ) : (
            <div className="h-[230px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={referrers} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: theme === 'dark' ? '#1b113c' : '#ffffff',
                      borderColor: theme === 'dark' ? 'rgba(192,132,252,0.3)' : '#e9d5ff',
                      borderRadius: 12,
                      fontSize: 12,
                      color: theme === 'dark' ? '#f5f3ff' : '#0f172a',
                    }}
                  />
                  <Bar dataKey="value" name="Cliques" fill="#A855F7" radius={[0, 6, 6, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Breakdowns: Devices, Browsers, Geography */}
      <div className="grid md:grid-cols-3 gap-6">
        <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Dispositivos</h3>
          {devices.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-purple-200/70 py-8 text-center">Sem dados ainda.</p>
          ) : (
            <div className="flex items-center gap-4">
              <div className="w-32 h-32 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={devices} dataKey="value" nameKey="name" innerRadius={34} outerRadius={54} paddingAngle={2} stroke="none">
                      {devices.map((entry, idx) => (
                        <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 space-y-2 text-xs">
                {devices.map((d, idx) => (
                  <div key={d.name} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-slate-700 dark:text-purple-100/90 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      {d.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {d.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Navegadores</h3>
          {browsers.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-purple-200/70 py-8 text-center">Sem dados ainda.</p>
          ) : (
            <div className="space-y-3">
              {browsers.map((b) => (
                <div key={b.name} className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-purple-100/90 truncate">{b.name}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {b.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            País e cidade aproximada
          </h3>
          {locations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-purple-200/70 py-8 text-center">Sem dados ainda.</p>
          ) : (
            <div className="space-y-3">
              {locations.map((loc) => (
                <div key={loc.name} className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-700 dark:text-purple-100/90 truncate">{loc.name}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white shrink-0">
                    {loc.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Individual Click Events Table */}
      <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-purple-200/70 dark:border-purple-400/15 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Histórico detalhado de cliques
          </h3>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-purple-200/75">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            LGPD: IPs não são armazenados; apenas métricas agregáveis e anônimas
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-purple-50/90 dark:bg-[#190f3a]/85 text-slate-600 dark:text-purple-200/80 border-b border-purple-200/70 dark:border-purple-400/15">
              <tr>
                <th className="py-3 px-4 font-semibold">Data e hora</th>
                <th className="py-3 px-4 font-semibold">Link</th>
                <th className="py-3 px-4 font-semibold">Localização</th>
                <th className="py-3 px-4 font-semibold">Dispositivo / Navegador</th>
                <th className="py-3 px-4 font-semibold">Origem</th>
                <th className="py-3 px-4 font-semibold text-right">Latência</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-200/60 dark:divide-purple-400/15">
              {filteredClicks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-slate-500 dark:text-purple-200/70">
                    Nenhum clique registrado neste filtro. Clique em "Abrir Link" em qualquer link para ver o rastreamento em ação.
                  </td>
                </tr>
              ) : (
                filteredClicks.slice(0, 60).map((c) => (
                  <tr key={c.id} className="hover:bg-purple-50/60 dark:hover:bg-purple-500/10">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-purple-100/85 whitespace-nowrap">
                      {new Date(c.clickedAt).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-purple-600 dark:text-fuchsia-300 whitespace-nowrap">
                      /{c.slug}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-purple-100/85">
                      {c.city && c.city !== 'Não informado' ? `${c.city}, ${c.country}` : c.country}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-purple-100/85 whitespace-nowrap">
                      {c.device} · {c.browser} ({c.os})
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-purple-200/75 truncate max-w-[180px]">
                      {c.referrer}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-purple-100/85 whitespace-nowrap">
                      {c.latencyMs}ms · {c.cacheStatus}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
