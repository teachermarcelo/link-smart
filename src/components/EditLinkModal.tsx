import React, { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Category, ShortLink } from '../types/index.ts';
import { normalizeSlug } from '../shared/validation.ts';
import { updateShortLink } from '../lib/firestoreService.ts';

interface EditLinkModalProps {
  link: ShortLink;
  categories: Category[];
  preferredProvider?: 'is.gd' | 'da.gd';
  onClose: () => void;
}

export function EditLinkModal({ link, categories, preferredProvider, onClose }: EditLinkModalProps) {
  const [slug, setSlug] = useState(link.slug);
  const [originalUrl, setOriginalUrl] = useState(link.originalUrl);
  const [title, setTitle] = useState(link.title);
  const [description, setDescription] = useState(link.description);
  const [categoryId, setCategoryId] = useState(link.categoryId);
  const [isActive, setIsActive] = useState(link.isActive);
  const [expiresAt, setExpiresAt] = useState(
    link.expiresAt ? new Date(link.expiresAt).toISOString().slice(0, 16) : ''
  );
  const [passwordMode, setPasswordMode] = useState<'keep' | 'set' | 'remove'>('keep');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (passwordMode === 'set' && newPassword.trim().length < 4) {
      setError('A nova senha deve ter pelo menos 4 caracteres.');
      return;
    }
    setSaving(true);
    try {
      await updateShortLink({
        existing: link,
        slug: normalizeSlug(slug),
        originalUrl,
        title,
        description,
        categoryId,
        isActive,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : '',
        passwordMode,
        newPassword,
        preferredProvider,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar alterações.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090516]/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl bg-white dark:bg-[#1b113c] border border-purple-200 dark:border-purple-400/25 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-purple-200/70 dark:border-purple-400/15">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Editar link personalizado
            </h3>
            <p className="text-xs font-mono text-purple-600 dark:text-fuchsia-300">/{link.slug}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 dark:text-purple-200/75 hover:text-slate-900 dark:hover:text-white rounded-xl hover:bg-purple-50 dark:hover:bg-purple-500/15"
            aria-label="Fechar modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/40 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Nome personalizado (slug)
              </label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(normalizeSlug(e.target.value))}
                className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Título interno
              </label>
              <input
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
              URL original de destino
            </label>
            <input
              type="text"
              required
              value={originalUrl}
              onChange={(e) => setOriginalUrl(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
              Descrição interna
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400 resize-none"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Categoria
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
              >
                <option value="" className="dark:bg-[#1e1342]">Sem categoria</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id} className="dark:bg-[#1e1342]">
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Data de expiração
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-purple-200/70 dark:border-purple-400/15 space-y-3">
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-purple-100 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 rounded accent-purple-500"
              />
              Link ativo (permitir redirecionamentos)
            </label>

            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Proteção por senha {link.hasPassword ? '(Atualmente protegido)' : '(Sem senha)'}
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-purple-50 dark:bg-[#150c32] border border-purple-200 dark:border-purple-400/20 rounded-xl">
                {(['keep', 'set', 'remove'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPasswordMode(mode)}
                    className={`py-1.5 px-2 text-xs font-semibold rounded-lg transition-all ${
                      passwordMode === mode
                        ? 'nav-active-royal text-white'
                        : 'text-slate-600 dark:text-purple-200/75'
                    }`}
                  >
                    {mode === 'keep' ? 'Manter atual' : mode === 'set' ? 'Definir nova' : 'Remover senha'}
                  </button>
                ))}
              </div>
              {passwordMode === 'set' && (
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Digite a nova senha (mín. 4 caracteres)"
                  className="mt-2.5 w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
                />
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-purple-200/70 dark:border-purple-400/15 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-purple-200 hover:bg-purple-50 dark:hover:bg-purple-500/15 rounded-xl transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white btn-orange-cta rounded-xl disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Salvar alterações
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
