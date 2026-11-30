import React, { useState } from 'react';
import { Check, Globe, ShieldCheck, User } from 'lucide-react';
import type { PlanTier, UserProfile } from '../types/index.ts';
import { getShortDomainHost, PLAN_QUOTAS, SHORT_DOMAIN_PRESETS } from '../shared/validation.ts';
import { updateUserProfileSettings } from '../lib/firestoreService.ts';

interface SettingsViewProps {
  profile: UserProfile;
  linkCount: number;
  categoryCount: number;
  webhookCount: number;
}

export function SettingsView({
  profile,
  linkCount,
  categoryCount,
  webhookCount,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [customDomain, setCustomDomain] = useState(getShortDomainHost(profile.customDomain));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [planBusy, setPlanBusy] = useState<PlanTier | null>(null);

  const currentQuota = PLAN_QUOTAS[profile.plan];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      await updateUserProfileSettings(profile.uid, {
        displayName,
        customDomain: customDomain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchPlan = async (tier: PlanTier) => {
    if (tier === profile.plan) return;
    setPlanBusy(tier);
    try {
      await updateUserProfileSettings(profile.uid, { plan: tier });
    } finally {
      setPlanBusy(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Configurações da conta, domínio e privacidade
        </h2>
        <p className="text-sm text-slate-600 dark:text-purple-200/75">
          Gerencie seu perfil, domínio personalizado dos links curtos, limites do plano e transparência LGPD.
        </p>
      </div>

      {/* Profile & Custom Domain */}
      <form
        onSubmit={handleSaveProfile}
        className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6 space-y-5"
      >
        <div className="flex items-center gap-3 pb-4 border-b border-purple-200/70 dark:border-purple-400/15">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-500 to-fuchsia-600 flex items-center justify-center text-white shadow-sm">
            <User className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              {profile.displayName}
            </div>
            <div className="text-xs text-slate-500 dark:text-purple-200/75">
              {profile.email} · Perfil: {profile.role === 'admin' ? 'Administrador' : 'Usuário'} · Plano {currentQuota.name}
            </div>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
              Nome de exibição
            </label>
            <input
              type="text"
              maxLength={120}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
              Domínio curto ativo (ex: is.gd ou domínio próprio)
            </label>
            <div className="relative">
              <Globe className="w-4 h-4 text-purple-500 dark:text-purple-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={120}
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                placeholder="is.gd"
                className="w-full pl-10 pr-3.5 py-2 text-sm font-mono bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="text-xs text-slate-500 dark:text-purple-200/70">Domínios prontos (ativos imediatamente):</span>
              {SHORT_DOMAIN_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCustomDomain(preset)}
                  className="text-xs font-mono font-semibold text-purple-600 dark:text-fuchsia-300 hover:underline"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          {saved && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              Alterações salvas
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white nav-active-royal rounded-xl transition-all disabled:opacity-50"
          >
            Salvar configurações
          </button>
        </div>
      </form>

      {/* Usage Quotas & Plans Comparison */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Planos e limites de uso
            </h3>
            <p className="text-xs text-slate-500 dark:text-purple-200/75">
              Uso atual: {linkCount}/{currentQuota.maxLinks} links · {categoryCount}/{currentQuota.maxCategories} categorias · {webhookCount}/{currentQuota.maxWebhooks} webhooks
            </p>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          {(['free', 'pro', 'enterprise'] as PlanTier[]).map((tier) => {
            const p = PLAN_QUOTAS[tier];
            const isCurrent = profile.plan === tier;
            return (
              <div
                key={tier}
                className={`surface-float border rounded-2xl p-6 flex flex-col justify-between ${
                  isCurrent
                    ? 'border-fuchsia-500 dark:border-fuchsia-400/70 ring-1 ring-fuchsia-500/30'
                    : 'border-purple-200/80 dark:border-purple-400/20'
                }`}
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2 mb-1">
                    <h4 className="text-base font-bold text-slate-900 dark:text-white">{p.name}</h4>
                    <span className="text-sm font-mono font-semibold text-purple-700 dark:text-fuchsia-300">
                      {p.priceMonthly}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-purple-200/75 mb-5">{p.audience}</p>

                  <dl className="space-y-2.5 text-xs border-t border-purple-200/70 dark:border-purple-400/15 pt-4">
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-purple-200/70">Links ativos</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        Até {p.maxLinks.toLocaleString('pt-BR')}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-purple-200/70">Categorias</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        Até {p.maxCategories}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-purple-200/70">Webhooks externos</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        Até {p.maxWebhooks}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-purple-200/70">Domínio customizado</dt>
                      <dd className="font-semibold text-slate-900 dark:text-white">
                        {p.customDomain ? 'Incluído' : 'Não incluído'}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500 dark:text-purple-200/70">Retenção de auditoria</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {p.auditRetentionDays} dias
                      </dd>
                    </div>
                  </dl>
                </div>

                <button
                  type="button"
                  disabled={isCurrent || planBusy === tier}
                  onClick={() => handleSwitchPlan(tier)}
                  className={`mt-6 w-full py-2.5 px-3 text-xs font-semibold rounded-xl transition-all ${
                    isCurrent
                      ? 'bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-200 cursor-default'
                      : 'nav-active-royal text-white'
                  }`}
                >
                  {isCurrent ? 'Plano atual' : planBusy === tier ? 'Atualizando...' : `Ativar plano ${p.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* LGPD Privacy & Data Minimization Transparency */}
      <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
          Transparência, Segurança e Conformidade LGPD
        </div>
        <p className="text-xs text-slate-600 dark:text-purple-200/80 leading-relaxed">
          O LINK SMART aplica minimização de dados por padrão (Lei nº 13.709/2018): endereços IP
          de visitantes nunca são persistidos em texto puro no banco de dados (utilizamos apenas
          hashes efêmeros com sal rotativo em memória para proteção contra spam e abuso). O
          rastreamento limita-se a informações técnicas agregáveis (país/cidade aproximada via
          cabeçalhos de rede, categoria de dispositivo, navegador e domínio de referência), sem
          cookies de rastreamento de terceiros.
        </p>
        <p className="text-xs text-slate-500 dark:text-purple-200/70">
          Consentimento registrado em:{' '}
          <span className="font-mono">
            {profile.lgpdConsentAt
              ? new Date(profile.lgpdConsentAt).toLocaleString('pt-BR')
              : 'Ativo'}
          </span>{' '}
          · Todos os dados da sua conta podem ser exportados em CSV nas abas Meus Links, Relatórios e Logs.
        </p>
      </section>
    </div>
  );
}
