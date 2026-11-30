import React, { useState } from 'react';
import {
  CheckCircle2,
  Key,
  Loader2,
  PauseCircle,
  PlayCircle,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  UserProfile,
  WebhookConfig,
  WebhookDeliveryRecord,
  WebhookEventType,
} from '../types/index.ts';
import { PLAN_QUOTAS } from '../shared/validation.ts';
import {
  createWebhook,
  deleteWebhook,
  toggleWebhookActive,
  updateWebhookDeliveryStatus,
} from '../lib/firestoreService.ts';
import { testWebhookOnServer } from '../lib/api.ts';

interface WebhooksViewProps {
  profile: UserProfile;
  webhooks: WebhookConfig[];
  deliveries: WebhookDeliveryRecord[];
  onDeliveryAdded: (delivery: WebhookDeliveryRecord) => void;
}

const ALL_EVENTS: { id: WebhookEventType; label: string }[] = [
  { id: 'link.clicked', label: 'link.clicked (Ao acessar um link)' },
  { id: 'link.created', label: 'link.created (Ao criar link)' },
  { id: 'link.updated', label: 'link.updated (Ao editar link)' },
  { id: 'link.deleted', label: 'link.deleted (Ao excluir link)' },
];

export function WebhooksView({
  profile,
  webhooks,
  deliveries,
  onDeliveryAdded,
}: WebhooksViewProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState(() => `whsec_${Math.random().toString(36).slice(2, 14)}`);
  const [events, setEvents] = useState<WebhookEventType[]>(['link.clicked', 'link.created']);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const quota = PLAN_QUOTAS[profile.plan];

  const toggleEvent = (ev: WebhookEventType) => {
    setEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSaving(true);
    try {
      await createWebhook({
        ownerId: profile.uid,
        plan: profile.plan,
        currentCount: webhooks.length,
        name,
        url,
        secret,
        events,
      });
      setName('');
      setUrl('');
      setSecret(`whsec_${Math.random().toString(36).slice(2, 14)}`);
      setFeedback('Webhook cadastrado e pronto para automações em tempo real.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar webhook.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (wh: WebhookConfig) => {
    setTestingId(wh.id);
    setError('');
    setFeedback('');
    try {
      const res = await testWebhookOnServer(wh);
      if (res.error) {
        setError(res.error);
      } else if (res.delivery) {
        onDeliveryAdded(res.delivery);
        await updateWebhookDeliveryStatus(wh.id, res.delivery.statusCode, res.delivery.deliveredAt);
        setFeedback(
          res.delivery.ok
            ? `Teste entregue com sucesso (HTTP ${res.delivery.statusCode} em ${res.delivery.latencyMs}ms).`
            : `Teste disparado com erro: ${res.delivery.error || `HTTP ${res.delivery.statusCode}`}`
        );
      }
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Webhooks e automações externas
          </h2>
          <p className="text-sm text-slate-600 dark:text-purple-200/75">
            Envie eventos assinados com HMAC-SHA256 (<span className="font-mono">X-LinkSmart-Signature</span>) para n8n, Zapier, Make ou sua API.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-purple-200/75">
          Uso do plano: {webhooks.length} / {quota.maxWebhooks} webhooks
        </div>
      </div>

      {/* Create Webhook Form */}
      <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
          Novo endpoint de webhook
        </h3>

        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Nome da integração
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: CRM / Zapier Cliques"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                URL de destino (HTTPS)
              </label>
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://hooks.suaempresa.com.br/linksmart"
                className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Segredo de assinatura (HMAC)
              </label>
              <div className="relative">
                <Key className="w-3.5 h-3.5 text-purple-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  maxLength={128}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
                />
              </div>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-2">
              Eventos monitorados
            </span>
            <div className="flex flex-wrap gap-3">
              {ALL_EVENTS.map((ev) => (
                <label
                  key={ev.id}
                  className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-purple-100/90 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={events.includes(ev.id)}
                    onChange={() => toggleEvent(ev.id)}
                    className="w-4 h-4 rounded accent-purple-500"
                  />
                  {ev.label}
                </label>
              ))}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/40 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          {feedback && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-500/40 text-xs text-emerald-700 dark:text-emerald-200">
              {feedback}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white btn-orange-cta rounded-xl disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Registrar webhook
            </button>
          </div>
        </form>
      </section>

      {/* Registered Webhooks */}
      <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-purple-200/70 dark:border-purple-400/15">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Webhooks configurados ({webhooks.length})
          </h3>
        </div>

        {webhooks.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-purple-200/70">
            Nenhum webhook cadastrado. Adicione um endpoint acima para integrar o LINK SMART aos seus fluxos externos.
          </div>
        ) : (
          <div className="divide-y divide-purple-200/60 dark:divide-purple-400/15">
            {webhooks.map((wh) => (
              <div key={wh.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <span>{wh.name}</span>
                    <span className="text-slate-300 dark:text-purple-400/40" aria-hidden="true">·</span>
                    <span
                      className={`text-xs font-semibold ${
                        wh.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {wh.isActive ? 'Ativo' : 'Pausado'}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-600 dark:text-purple-200/80 truncate">
                    {wh.url}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-purple-200/70">
                    Eventos: {wh.events.join(', ')}
                    {wh.lastTriggeredAt
                      ? ` · Último envio: HTTP ${wh.lastStatusCode} (${new Date(wh.lastTriggeredAt).toLocaleString('pt-BR')})`
                      : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingId === wh.id}
                    onClick={() => handleTest(wh)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white nav-active-royal rounded-xl transition-all disabled:opacity-50 whitespace-nowrap"
                  >
                    {testingId === wh.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Enviar teste
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleWebhookActive(wh)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-purple-100 border border-purple-200 dark:border-purple-400/25 rounded-xl hover:bg-purple-50 dark:hover:bg-purple-500/15 whitespace-nowrap"
                  >
                    {wh.isActive ? <PauseCircle className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
                    {wh.isActive ? 'Pausar' : 'Ativar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteWebhook(wh.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-500/35 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-500/15 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Deliveries */}
      <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-purple-200/70 dark:border-purple-400/15">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Histórico de entregas recentes
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-purple-50/90 dark:bg-[#190f3a]/85 text-slate-600 dark:text-purple-200/80 border-b border-purple-200/70 dark:border-purple-400/15">
              <tr>
                <th className="py-3 px-4 font-semibold">Horário</th>
                <th className="py-3 px-4 font-semibold">Webhook</th>
                <th className="py-3 px-4 font-semibold">Evento</th>
                <th className="py-3 px-4 font-semibold">Resultado</th>
                <th className="py-3 px-4 font-semibold text-right">Latência</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-200/60 dark:divide-purple-400/15">
              {deliveries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-slate-500 dark:text-purple-200/70">
                    Nenhuma entrega registrada nesta sessão.
                  </td>
                </tr>
              ) : (
                deliveries.map((d) => (
                  <tr key={d.id} className="hover:bg-purple-50/60 dark:hover:bg-purple-500/10">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-purple-200/80 whitespace-nowrap">
                      {new Date(d.deliveredAt).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                      {d.webhookName}
                    </td>
                    <td className="py-3 px-4 font-mono text-purple-700 dark:text-fuchsia-300">
                      {d.event}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 font-mono ${
                          d.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {d.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        {d.ok ? `HTTP ${d.statusCode}` : d.error || `HTTP ${d.statusCode}`}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-purple-100/85">
                      {d.latencyMs}ms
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
