import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FolderPlus,
  Lock,
  PauseCircle,
  PlayCircle,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, ShortLink, UserProfile } from '../types/index.ts';
import {
  getEffectiveDisplayUrl,
  getEffectiveShortUrl,
  getLinkStatus,
  getPreferredShortProvider,
  isLegacyFakeDomain,
} from '../shared/validation.ts';
import {
  createCategory,
  deleteCategory,
  deleteShortLink,
  recordExportAuditLog,
  saveLinkShortUrl,
  toggleShortLinkActive,
} from '../lib/firestoreService.ts';
import { downloadServerCsv, provisionShortAliasOnServer } from '../lib/api.ts';

interface LinksLibraryViewProps {
  profile: UserProfile;
  links: ShortLink[];
  categories: Category[];
  initialSearch?: string;
  openCategoriesNonce?: number;
  onEdit: (link: ShortLink) => void;
  onOpenQr: (link: ShortLink) => void;
  onOpenStats: (link: ShortLink) => void;
  onNavigateCreate: () => void;
}

type StatusFilter = 'all' | 'active' | 'inactive' | 'expired' | 'password';
type SortOption = 'newest' | 'clicks' | 'alpha' | 'expiring';

function formatCreatedDate(createdAt: unknown): string {
  if (!createdAt) return 'Agora';
  const seconds = (createdAt as { seconds?: number })?.seconds;
  if (typeof seconds === 'number') {
    return new Date(seconds * 1000).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  if (typeof createdAt === 'string') {
    const parsed = Date.parse(createdAt);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
  }
  return 'Agora';
}

export function LinksLibraryView({
  profile,
  links,
  categories,
  initialSearch = '',
  openCategoriesNonce = 0,
  onEdit,
  onOpenQr,
  onOpenStats,
  onNavigateCreate,
}: LinksLibraryViewProps) {
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Category manager state
  const [showCatPanel, setShowCatPanel] = useState(false);
  const [catName, setCatName] = useState('');
  const [catColor, setCatColor] = useState('#A855F7');
  const [catDesc, setCatDesc] = useState('');
  const [catError, setCatError] = useState('');
  const [catSaving, setCatSaving] = useState(false);

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    if (openCategoriesNonce > 0) {
      setShowCatPanel(true);
    }
  }, [openCategoriesNonce]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = links.filter((link) => {
      if (q) {
        const hay = `${link.slug} ${link.title} ${link.originalUrl} ${link.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const status = getLinkStatus(link);
      if (statusFilter === 'active' && status !== 'active') return false;
      if (statusFilter === 'inactive' && status !== 'inactive') return false;
      if (statusFilter === 'expired' && status !== 'expired') return false;
      if (statusFilter === 'password' && !link.hasPassword) return false;
      if (categoryFilter !== 'all' && link.categoryId !== categoryFilter) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'clicks') return (b.totalClicks || 0) - (a.totalClicks || 0);
      if (sortBy === 'alpha') return a.slug.localeCompare(b.slug, 'pt-BR');
      if (sortBy === 'expiring') {
        const aExp = a.expiresAt ? Date.parse(a.expiresAt) : Number.MAX_SAFE_INTEGER;
        const bExp = b.expiresAt ? Date.parse(b.expiresAt) : Number.MAX_SAFE_INTEGER;
        return aExp - bExp;
      }
      const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return bSec - aSec;
    });

    return list;
  }, [links, search, statusFilter, categoryFilter, sortBy]);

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

  const handleToggle = async (link: ShortLink) => {
    setBusyId(link.id);
    try {
      await toggleShortLinkActive(link);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (link: ShortLink) => {
    setBusyId(link.id);
    try {
      await deleteShortLink(link);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const headers = [
        'Slug',
        'Link Curto',
        'URL Original',
        'Título',
        'Categoria',
        'Status',
        'Protegido por Senha',
        'Total de Cliques',
        'Expiração',
        'Descrição',
      ];
      const rows = filteredLinks.map((l) => [
        l.slug,
        getEffectiveShortUrl(l, profile.customDomain),
        l.originalUrl,
        l.title,
        categoryMap.get(l.categoryId)?.name || '',
        getLinkStatus(l),
        l.hasPassword ? 'Sim' : 'Não',
        l.totalClicks || 0,
        l.expiresAt || '',
        l.description || '',
      ]);
      await downloadServerCsv(`link-smart-links-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
      await recordExportAuditLog(profile.uid, `Exportação CSV de ${filteredLinks.length} links`);
    } finally {
      setExporting(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setCatError('');
    setCatSaving(true);
    try {
      await createCategory({
        ownerId: profile.uid,
        plan: profile.plan,
        currentCount: categories.length,
        name: catName,
        color: catColor,
        description: catDesc,
      });
      setCatName('');
      setCatDesc('');
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'Erro ao criar categoria.');
    } finally {
      setCatSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Utility Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Gerenciamento de links
          </h2>
          <p className="text-sm text-slate-600 dark:text-purple-200/75">
            {filteredLinks.length} de {links.length} links exibidos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowCatPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 hover:bg-purple-50 dark:hover:bg-[#35246b] rounded-xl transition-colors whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
            Categorias ({categories.length})
          </button>
          <button
            type="button"
            disabled={exporting || filteredLinks.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 hover:bg-purple-50 dark:hover:bg-[#35246b] rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
            {exporting ? 'Exportando...' : 'Exportar CSV'}
          </button>
        </div>
      </div>

      {/* Category Manager Panel */}
      {showCatPanel && (
        <section className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Organizar categorias
            </h3>
            <button
              type="button"
              onClick={() => setShowCatPanel(false)}
              className="p-1 text-slate-500 dark:text-purple-200/70 hover:text-slate-900 dark:hover:text-white"
              aria-label="Fechar painel de categorias"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleCreateCategory} className="grid sm:grid-cols-12 gap-3 mb-4">
            <input
              type="text"
              required
              maxLength={60}
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nome da categoria (ex: Campanhas)"
              className="sm:col-span-4 px-3.5 py-2 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
            />
            <input
              type="text"
              maxLength={200}
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Descrição breve (opcional)"
              className="sm:col-span-5 px-3.5 py-2 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
            />
            <div className="sm:col-span-1 flex items-center">
              <input
                type="color"
                value={catColor}
                onChange={(e) => setCatColor(e.target.value)}
                className="w-full h-[38px] p-1 bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 rounded-xl cursor-pointer"
                aria-label="Cor da categoria"
              />
            </div>
            <button
              type="submit"
              disabled={catSaving}
              className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white nav-active-royal rounded-xl whitespace-nowrap"
            >
              Criar categoria
            </button>
          </form>

          {catError && (
            <p className="text-xs text-rose-600 dark:text-rose-300 mb-3">{catError}</p>
          )}

          {categories.length > 0 && (
            <div className="divide-y divide-purple-200/60 dark:divide-purple-400/15 border-t border-purple-200/70 dark:border-purple-400/15">
              {categories.map((cat) => (
                <div key={cat.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {cat.name}
                    </span>
                    {cat.description && (
                      <span className="text-xs text-slate-500 dark:text-purple-200/70 truncate">
                        · {cat.description}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteCategory(cat.id)}
                    className="text-xs text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap"
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Search, Segmented Status Filter, Category & Sort Controls */}
      <div className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-4 space-y-3">
        <div className="grid md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-purple-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome personalizado, URL original ou descrição..."
              className="w-full pl-10 pr-3.5 py-2 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
            >
              <option value="all" className="dark:bg-[#1e1342]">Todas as categorias</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id} className="dark:bg-[#1e1342]">
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
            >
              <option value="newest" className="dark:bg-[#1e1342]">Ordenar: Mais recentes</option>
              <option value="clicks" className="dark:bg-[#1e1342]">Ordenar: Mais clicados</option>
              <option value="alpha" className="dark:bg-[#1e1342]">Ordenar: Nome A-Z</option>
              <option value="expiring" className="dark:bg-[#1e1342]">Ordenar: Próximos a expirar</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-purple-50 dark:bg-[#190f3a]/85 border border-purple-200/80 dark:border-purple-400/20 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'active', label: 'Ativos' },
              { id: 'inactive', label: 'Pausados' },
              { id: 'expired', label: 'Expirados' },
              { id: 'password', label: 'Com senha' },
            ] as { id: StatusFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'nav-active-royal text-white'
                  : 'text-slate-600 dark:text-purple-200/75 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Links List */}
      {filteredLinks.length === 0 ? (
        <div className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-12 text-center">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1.5">
            {links.length === 0 ? 'Sua biblioteca de links está vazia' : 'Nenhum link encontrado com esses filtros'}
          </h3>
          <p className="text-sm text-slate-600 dark:text-purple-200/75 max-w-md mx-auto mb-6">
            {links.length === 0
              ? 'Crie seu primeiro link encurtado personalizado para acompanhar cliques, gerar QR Codes e automatizar webhooks.'
              : 'Limpe os termos de busca ou ajuste os filtros de status e categoria.'}
          </p>
          {links.length === 0 ? (
            <button
              type="button"
              onClick={onNavigateCreate}
              className="px-4 py-2 text-sm font-semibold text-white btn-orange-cta rounded-xl"
            >
              Criar primeiro link
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
                setCategoryFilter('all');
              }}
              className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-purple-100 border border-purple-300 dark:border-purple-400/30 rounded-xl hover:bg-purple-50 dark:hover:bg-purple-500/20"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredLinks.map((link) => {
            const status = getLinkStatus(link);
            const cat = categoryMap.get(link.categoryId);
            const shortFull = getEffectiveShortUrl(link, profile.customDomain);
            const shortDisplay = getEffectiveDisplayUrl(link, profile.customDomain);

            return (
              <article
                key={link.id}
                className="surface-float surface-float-interactive border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-5"
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  {/* Link Main Info */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                        {link.title || link.slug}
                      </h3>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <a
                        href={shortFull}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:text-violet-600 dark:hover:text-violet-300 hover:underline inline-flex items-center gap-1 truncate"
                      >
                        {shortDisplay}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-2xl">
                      {link.originalUrl}
                    </div>

                    {link.description && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                        {link.description}
                      </p>
                    )}

                    {/* Clean Unboxed Metadata Line (Zero Pills) */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-0.5">
                      <span
                        className={`font-semibold ${
                          status === 'active'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : status === 'inactive'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {status === 'active'
                          ? 'Ativo'
                          : status === 'inactive'
                            ? 'Pausado'
                            : 'Expirado'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                        {(link.totalClicks || 0).toLocaleString('pt-BR')} cliques
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Criado em {formatCreatedDate(link.createdAt)}</span>
                      {cat && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-xs inline-block"
                              style={{ backgroundColor: cat.color }}
                            />
                            {cat.name}
                          </span>
                        </>
                      )}
                      {link.hasPassword && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-violet-700 dark:text-violet-300 font-medium">
                            <Lock className="w-3 h-3" />
                            Protegido por senha
                          </span>
                        </>
                      )}
                      {link.expiresAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Expira em {new Date(link.expiresAt).toLocaleDateString('pt-BR')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Distinct Colorful Actions Row: EDITAR | COPIAR | QR CODE | ESTATÍSTICAS | EXCLUIR + Toggle */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === link.id}
                      onClick={() => handleToggle(link)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/50 hover:bg-amber-100 dark:hover:bg-amber-900/40 rounded-xl transition-colors whitespace-nowrap"
                      title={link.isActive ? 'Pausar link' : 'Reativar link'}
                    >
                      {link.isActive ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          Pausar
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          Ativar
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onEdit(link)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopy(link)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-sm shadow-indigo-500/20 rounded-xl transition-all whitespace-nowrap"
                    >
                      {copiedId === link.id ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === link.id ? 'Copiado' : 'Copiar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQr(link)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-fuchsia-700 dark:text-fuchsia-300 bg-fuchsia-50 dark:bg-fuchsia-950/40 border border-fuchsia-200/80 dark:border-fuchsia-800/50 hover:bg-fuchsia-100 dark:hover:bg-fuchsia-900/40 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      QR Code
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenStats(link)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/80 dark:border-cyan-800/50 hover:bg-cyan-100 dark:hover:bg-cyan-900/40 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      Estatísticas
                    </button>

                    {confirmDeleteId === link.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyId === link.id}
                          onClick={() => handleDelete(link)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl whitespace-nowrap"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(link.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/50 hover:bg-rose-100 dark:hover:bg-rose-900/40 rounded-xl transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Excluir
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
