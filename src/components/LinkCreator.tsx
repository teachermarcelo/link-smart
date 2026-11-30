import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  ExternalLink,
  FolderOpen,
  Link2,
  Loader2,
  QrCode,
  Settings2,
  Shuffle,
  XCircle,
} from 'lucide-react';
import type { Category, ShortLink, UserProfile } from '../types/index.ts';
import {
  generateSmartSlug,
  getEffectiveShortUrl,
  getPreferredShortProvider,
  getShortDomainHost,
  isLegacyFakeDomain,
  normalizeSlug,
  SHORT_DOMAIN_PRESETS,
  validateOriginalUrl,
  validateSlug,
} from '../shared/validation.ts';
import { checkSlugAvailabilityServer, provisionShortAliasOnServer } from '../lib/api.ts';
import {
  createShortLink,
  saveLinkShortUrl,
  updateUserProfileSettings,
} from '../lib/firestoreService.ts';

interface LinkCreatorProps {
  profile: UserProfile;
  categories: Category[];
  currentLinkCount: number;
  latestLink?: ShortLink | null;
  focusNonce?: number;
  onCreated?: (link: ShortLink) => void;
  onEdit: (link: ShortLink) => void;
  onOpenQr: (link: ShortLink) => void;
}

export function LinkCreator({
  profile,
  categories,
  currentLinkCount,
  latestLink,
  focusNonce,
  onCreated,
  onEdit,
  onOpenQr,
}: LinkCreatorProps) {
  const [originalUrl, setOriginalUrl] = useState('');
  const [slug, setSlug] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [password, setPassword] = useState('');

  const [slugState, setSlugState] = useState<{
    status: 'idle' | 'checking' | 'available' | 'unavailable';
    message: string;
  }>({ status: 'idle', message: '' });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdLink, setCreatedLink] = useState<ShortLink | null>(null);
  const [justCreated, setJustCreated] = useState(false);
  const [copied, setCopied] = useState(false);

  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusNonce && focusNonce > 0) {
      urlInputRef.current?.focus();
      urlInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusNonce]);

  const activeHost = getShortDomainHost(profile.customDomain);
  const domainOptions = Array.from(new Set([activeHost, ...SHORT_DOMAIN_PRESETS]));

  const handleDomainPrefixChange = async (nextHost: string) => {
    try {
      await updateUserProfileSettings(profile.uid, { customDomain: nextHost });
    } catch {
      // Non-blocking preference save
    }
  };

  // Automatic debounced slug availability check
  useEffect(() => {
    const trimmed = slug.trim().toLowerCase();
    if (!trimmed) {
      setSlugState({ status: 'idle', message: '' });
      return;
    }

    const localCheck = validateSlug(trimmed);
    if (!localCheck.valid) {
      setSlugState({
        status: 'unavailable',
        message: localCheck.error || 'Nome inválido.',
      });
      return;
    }

    setSlugState({ status: 'checking', message: 'Verificando...' });
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await checkSlugAvailabilityServer(localCheck.slug);
        if (cancelled) return;
        if (res.available) {
          setSlugState({ status: 'available', message: 'Disponível' });
        } else {
          setSlugState({
            status: 'unavailable',
            message: res.reason || 'Indisponível',
          });
        }
      } catch {
        if (!cancelled) {
          setSlugState({ status: 'idle', message: '' });
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug]);

  const handleAutoGenerateSlug = () => {
    setSlug(generateSmartSlug(6));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const urlValidation = validateOriginalUrl(originalUrl);
    if (!urlValidation.valid) {
      setError(urlValidation.error || 'URL inválida.');
      return;
    }

    const finalSlug = slug.trim() ? normalizeSlug(slug) : generateSmartSlug(6);
    const slugValidation = validateSlug(finalSlug);
    if (!slugValidation.valid) {
      setError(slugValidation.error || 'Nome personalizado inválido.');
      return;
    }

    if (slugState.status === 'unavailable') {
      setError(slugState.message || 'O nome escolhido não está disponível.');
      return;
    }

    if (password.trim() && password.trim().length < 4) {
      setError('A senha opcional do link deve ter pelo menos 4 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createShortLink({
        ownerId: profile.uid,
        plan: profile.plan,
        currentLinkCount,
        originalUrl: urlValidation.normalized || originalUrl,
        slug: slugValidation.slug,
        title: title.trim() || slugValidation.slug,
        description: description.trim(),
        categoryId,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : '',
        password: password.trim() || undefined,
        preferredProvider: getPreferredShortProvider(activeHost),
      });

      setCreatedLink(created);
      setJustCreated(true);
      setOriginalUrl('');
      setSlug('');
      setTitle('');
      setDescription('');
      setCategoryId('');
      setExpiresAt('');
      setPassword('');
      setSlugState({ status: 'idle', message: '' });
      onCreated?.(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar link curto.');
    } finally {
      setSubmitting(false);
    }
  };

  const spotlightLink = createdLink || latestLink || null;
  const spotlightFullUrl = spotlightLink
    ? getEffectiveShortUrl(spotlightLink, activeHost)
    : `https://${activeHost}/seu-link`;

  const handleCopySpotlight = async () => {
    if (!spotlightLink) return;
    let url = getEffectiveShortUrl(spotlightLink, activeHost);
    if (!spotlightLink.shortUrl || isLegacyFakeDomain(spotlightLink.shortUrl)) {
      const res = await provisionShortAliasOnServer({
        slug: spotlightLink.slug,
        provider: getPreferredShortProvider(activeHost),
      });
      if (res?.shortUrl) {
        url = res.shortUrl;
        void saveLinkShortUrl(spotlightLink.id, res.shortUrl);
      }
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section className="surface-float border border-purple-200/80 dark:border-purple-400/25 rounded-2xl p-5 sm:p-6">
      <div className="grid lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Creation Form */}
        <form onSubmit={handleSubmit} className="lg:col-span-7 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#a855f7] via-[#c026d3] to-[#7c3aed] flex items-center justify-center text-white shadow-md shadow-purple-500/30 shrink-0">
                <Link2 className="w-5 h-5 -rotate-45" />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                  Criar Novo Link
                </h2>
                <p className="text-xs text-slate-500 dark:text-purple-200/75 mt-0.5">
                  Encurte, personalize e acompanhe os resultados em tempo real.
                </p>
              </div>
            </div>

            {/* Original URL Field */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                URL original (link de destino)
              </label>
              <div className="relative">
                <Link2 className="w-4 h-4 text-purple-500 dark:text-purple-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={urlInputRef}
                  type="text"
                  required
                  value={originalUrl}
                  onChange={(e) => {
                    setOriginalUrl(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="https://www.exemplo.com.br/produtos/oferta-especial"
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-purple-50/70 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-400 transition-all"
                />
              </div>
            </div>

            {/* Custom Slug + Category Row */}
            <div className="grid sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-7">
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-purple-100/90 truncate">
                    Nome do link (personalizado)
                  </label>
                  <button
                    type="button"
                    onClick={handleAutoGenerateSlug}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-600 dark:text-purple-300 hover:text-purple-800 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Shuffle className="w-3 h-3" />
                    Automático
                  </button>
                </div>

                <div className="flex items-center bg-purple-50/70 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 rounded-xl focus-within:ring-2 focus-within:ring-purple-500/40 focus-within:border-purple-400 overflow-hidden transition-all">
                  <select
                    aria-label="Domínio curto ativo"
                    value={activeHost}
                    onChange={(e) => void handleDomainPrefixChange(e.target.value)}
                    className="px-2.5 py-2.5 text-xs font-mono font-bold text-purple-700 dark:text-purple-200 bg-purple-100/90 dark:bg-[#1f1344] border-r border-purple-200 dark:border-purple-400/20 focus:outline-none cursor-pointer shrink-0"
                  >
                    {domainOptions.map((host) => (
                      <option key={host} value={host} className="bg-white dark:bg-[#1c123f] text-slate-900 dark:text-white">
                        {host}/
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(normalizeSlug(e.target.value))}
                    placeholder="oferta-especial"
                    className="w-full min-w-0 px-3 py-2.5 text-sm font-mono bg-transparent focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45"
                  />
                  {slugState.status === 'checking' && (
                    <span className="pr-2.5 text-purple-400 shrink-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    </span>
                  )}
                  {slugState.status === 'available' && (
                    <span className="pr-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                      <Check className="w-3.5 h-3.5" />
                      Disponível
                    </span>
                  )}
                  {slugState.status === 'unavailable' && (
                    <span className="pr-3 inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0">
                      <XCircle className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
                {slugState.status === 'unavailable' && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                    {slugState.message}
                  </p>
                )}
              </div>

              <div className="sm:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                  Categoria
                </label>
                <div className="relative">
                  <FolderOpen className="w-4 h-4 text-purple-500 dark:text-purple-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-purple-50/70 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-400"
                  >
                    <option value="" className="bg-white dark:bg-[#1c123f]">
                      Sem categoria
                    </option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id} className="bg-white dark:bg-[#1c123f]">
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Expandable Advanced Options */}
            {showAdvanced && (
              <div className="pt-3 border-t border-purple-200/70 dark:border-purple-400/15 grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1">
                    Título interno
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Campanha Principal"
                    className="w-full px-3 py-2 text-xs bg-purple-50/70 dark:bg-[#24174c] border border-purple-200 dark:border-purple-400/20 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-purple-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1">
                    Data de expiração
                  </label>
                  <input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-purple-50/70 dark:bg-[#24174c] border border-purple-200 dark:border-purple-400/20 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-purple-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1">
                    Senha opcional
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Proteger acesso (mín. 4 caracteres)"
                    className="w-full px-3 py-2 text-xs bg-purple-50/70 dark:bg-[#24174c] border border-purple-200 dark:border-purple-400/20 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-purple-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-purple-200/80 mb-1">
                    Descrição interna
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Notas da campanha"
                    className="w-full px-3 py-2 text-xs bg-purple-50/70 dark:bg-[#24174c] border border-purple-200 dark:border-purple-400/20 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-purple-400"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-200">
                {error}
              </div>
            )}
          </div>

          {/* Bottom Form Action Bar: Advanced Options + Orange CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100/90 bg-purple-100/70 dark:bg-[#2a1c58]/80 hover:bg-purple-200/70 dark:hover:bg-[#35246b] border border-purple-200 dark:border-purple-400/20 rounded-xl transition-colors whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Opções avançadas
              {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <button
              type="submit"
              disabled={submitting || slugState.status === 'checking' || slugState.status === 'unavailable'}
              className="btn-orange-cta inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-bold text-white rounded-xl transition-all hover:-translate-y-0.5 disabled:opacity-50 disabled:hover:translate-y-0 whitespace-nowrap"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4 -rotate-45" />}
              Gerar Link Curto
            </button>
          </div>
        </form>

        {/* Right Spotlight Panel: Generated Link / Latest Link Ready to Share */}
        <div className="lg:col-span-5 rounded-2xl bg-purple-100/60 dark:bg-[#190f3a]/90 border border-purple-200/90 dark:border-purple-400/20 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {justCreated
                  ? 'Link gerado com sucesso!'
                  : spotlightLink
                    ? 'Link curto pronto para compartilhar'
                    : 'Seu link curto aparecerá aqui'}
              </span>
            </div>

            {/* High-Contrast Crisp White Link Display Bar (Signature Detail from Mockup) */}
            <div className="bg-white rounded-xl p-1.5 pl-3.5 flex items-center justify-between gap-2 shadow-md border border-purple-200/80 dark:border-transparent">
              <div className="flex items-center gap-2.5 min-w-0">
                <Link2 className="w-4 h-4 text-purple-600 -rotate-45 shrink-0" />
                <span className="text-sm font-mono font-bold text-slate-900 truncate">
                  {spotlightFullUrl}
                </span>
              </div>
              <button
                type="button"
                disabled={!spotlightLink}
                onClick={() => void handleCopySpotlight()}
                className="w-9 h-9 rounded-lg nav-active-royal text-white flex items-center justify-center hover:opacity-95 transition-opacity disabled:opacity-40 shrink-0"
                title="Copiar link curto"
                aria-label="Copiar link curto"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>

            {spotlightLink ? (
              <p className="text-xs text-slate-600 dark:text-purple-200/70 truncate">
                Destino: {spotlightLink.originalUrl}
              </p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-purple-200/65">
                Insira qualquer endereço à esquerda e clique em Gerar Link Curto para obter seu endereço curto ativo.
              </p>
            )}
          </div>

          {/* 4 Quick Action Buttons Matching Mockup: Copiar | Abrir Link | QR Code | Editar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              disabled={!spotlightLink}
              onClick={() => void handleCopySpotlight()}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/90 hover:bg-purple-50 dark:hover:bg-[#382673] border border-purple-200 dark:border-purple-400/25 rounded-xl transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>

            <a
              href={spotlightLink ? spotlightFullUrl : '#'}
              target={spotlightLink ? '_blank' : undefined}
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!spotlightLink) e.preventDefault();
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/90 hover:bg-purple-50 dark:hover:bg-[#382673] border border-purple-200 dark:border-purple-400/25 rounded-xl transition-colors whitespace-nowrap ${
                !spotlightLink ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Abrir Link
            </a>

            <button
              type="button"
              disabled={!spotlightLink}
              onClick={() => spotlightLink && onOpenQr(spotlightLink)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/90 hover:bg-purple-50 dark:hover:bg-[#382673] border border-purple-200 dark:border-purple-400/25 rounded-xl transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5" />
              QR Code
            </button>

            <button
              type="button"
              disabled={!spotlightLink}
              onClick={() => spotlightLink && onEdit(spotlightLink)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/90 hover:bg-purple-50 dark:hover:bg-[#382673] border border-purple-200 dark:border-purple-400/25 rounded-xl transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Editar
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
