import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RefreshCw, Search } from 'lucide-react';
import type { AuditLog, PerformanceSnapshot, UserProfile } from '../types/index.ts';
import { downloadServerCsv } from '../lib/api.ts';
import { recordExportAuditLog } from '../lib/firestoreService.ts';

interface LogsPerformanceViewProps {
  profile: UserProfile;
  logs: AuditLog[];
  performance: PerformanceSnapshot;
  onRefresh: () => void;
  theme: 'light' | 'dark';
}

export function LogsPerformanceView({
  profile,
  logs,
  performance,
  onRefresh,
  theme,
}: LogsPerformanceViewProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [exporting, setExporting] = useState(false);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter !== 'all' && l.action !== actionFilter) return false;
      if (q) {
        const hay = `${l.action} ${l.slug} ${l.details} ${l.statusCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, actionFilter]);

  const latencySeries = useMemo(() => {
    return logs
      .slice(0, 24)
      .reverse()
      .map((l, idx) => ({
        label: l.slug ? `/${l.slug}` : `#${idx + 1}`,
        latencia: l.latencyMs,
      }));
  }, [logs]);

  const handleExportLogs = async () => {
    setExporting(true);
    try {
      const headers = ['Data e Hora', 'Ação', 'Slug', 'Status HTTP', 'Latência (ms)', 'Cache', 'Detalhes'];
      const rows = filteredLogs.map((l) => [
        l.occurredAt,
        l.action,
        l.slug,
        l.statusCode,
        l.latencyMs,
        l.cacheStatus,
        l.details,
      ]);
      await downloadServerCsv(
        `link-smart-auditoria-${new Date().toISOString().slice(0, 10)}.csv`,
        headers,
        rows
      );
      await recordExportAuditLog(profile.uid, `Exportação CSV de ${filteredLogs.length} logs de auditoria`);
    } finally {
      setExporting(false);
    }
  };

  const gridColor = theme === 'dark' ? 'rgba(192,132,252,0.14)' : '#e9d5ff';
  const tickColor = theme === 'dark' ? '#c4b5fd' : '#64748b';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Logs de auditoria e monitoramento de desempenho
          </h2>
          <p className="text-sm text-slate-600 dark:text-purple-200/75">
            Rastreabilidade completa de redirecionamentos, alterações administrativas, cache e latência em tempo real.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 hover:bg-purple-50 dark:hover:bg-[#35246b] rounded-xl whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
            Atualizar
          </button>
          <button
            type="button"
            disabled={exporting || filteredLogs.length === 0}
            onClick={handleExportLogs}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 hover:bg-purple-50 dark:hover:bg-[#35246b] rounded-xl disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* Real-time Performance KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="surface-float surface-float-interactive border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-purple-200/75 mb-1.5">Latência média</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-purple-600 dark:text-purple-300">
            {performance.avgLatencyMs}ms
          </div>
        </div>
        <div className="surface-float surface-float-interactive border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-purple-200/75 mb-1.5">Latência P95</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-fuchsia-600 dark:text-fuchsia-300">
            {performance.p95LatencyMs}ms
          </div>
        </div>
        <div className="surface-float surface-float-interactive border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-purple-200/75 mb-1.5">Taxa de cache hit</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {performance.cacheHitRate}%
          </div>
        </div>
        <div className="surface-float surface-float-interactive border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-purple-200/75 mb-1.5">Camada de cache</div>
          <div className="text-2xl font-extrabold font-mono text-sky-600 dark:text-sky-400">
            {performance.cacheBackend}
          </div>
        </div>
        <div className="surface-float surface-float-interactive border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-500 dark:text-purple-200/75 mb-1.5">Redirecionamentos</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-orange-600 dark:text-orange-400">
            {performance.totalRedirectsServed.toLocaleString('pt-BR')}
          </div>
        </div>
      </section>

      {/* Latency Histogram */}
      {latencySeries.length > 0 && (
        <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
            Tempo de resposta dos eventos recentes (ms)
          </h3>
          <p className="text-xs text-slate-500 dark:text-purple-200/75 mb-4">
            Monitoramento por operação de redirecionamento e mutação
          </p>
          <div className="h-[190px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={latencySeries} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 10 }} axisLine={false} tickLine={false} />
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
                <Bar dataKey="latencia" name="Latência (ms)" fill="#A855F7" radius={[6, 6, 0, 0]} barSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Detailed Audit Table */}
      <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-purple-200/70 dark:border-purple-400/15 grid md:grid-cols-12 gap-3">
          <div className="md:col-span-8 relative">
            <Search className="w-4 h-4 text-purple-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar logs por slug, status HTTP ou detalhe..."
              className="w-full pl-10 pr-3.5 py-2 text-xs bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
            />
          </div>
          <div className="md:col-span-4">
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
            >
              <option value="all" className="dark:bg-[#1e1342]">Todos os eventos</option>
              <option value="link.redirect" className="dark:bg-[#1e1342]">Redirecionamentos (302)</option>
              <option value="link.created" className="dark:bg-[#1e1342]">Criação de link</option>
              <option value="link.updated" className="dark:bg-[#1e1342]">Edição de link</option>
              <option value="link.deleted" className="dark:bg-[#1e1342]">Exclusão de link</option>
              <option value="link.unlock_failed" className="dark:bg-[#1e1342]">Falha de senha (403)</option>
              <option value="webhook.dispatched" className="dark:bg-[#1e1342]">Disparos de webhook</option>
              <option value="export.csv" className="dark:bg-[#1e1342]">Exportações CSV</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-purple-50/90 dark:bg-[#190f3a]/85 text-slate-600 dark:text-purple-200/80 border-b border-purple-200/70 dark:border-purple-400/15">
              <tr>
                <th className="py-3 px-4 font-semibold">Timestamp</th>
                <th className="py-3 px-4 font-semibold">Evento</th>
                <th className="py-3 px-4 font-semibold">Slug</th>
                <th className="py-3 px-4 font-semibold">HTTP</th>
                <th className="py-3 px-4 font-semibold">Cache</th>
                <th className="py-3 px-4 font-semibold text-right">Latência</th>
                <th className="py-3 px-4 font-semibold">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-200/60 dark:divide-purple-400/15">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500 dark:text-purple-200/70">
                    Nenhum registro de auditoria encontrado.
                  </td>
                </tr>
              ) : (
                filteredLogs.slice(0, 100).map((log) => (
                  <tr key={log.id} className="hover:bg-purple-50/60 dark:hover:bg-purple-500/10">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-purple-200/80 whitespace-nowrap">
                      {new Date(log.occurredAt).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 font-mono text-purple-600 dark:text-fuchsia-300 whitespace-nowrap">
                      {log.slug ? `/${log.slug}` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          log.statusCode >= 400
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        }
                      >
                        {log.statusCode || '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-purple-200/75 whitespace-nowrap">
                      {log.cacheStatus}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-purple-100/85 whitespace-nowrap">
                      {log.latencyMs}ms
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-purple-200/75 max-w-md truncate">
                      {log.details}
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
