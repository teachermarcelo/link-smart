import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Download, ImagePlus, Palette, Trash2 } from 'lucide-react';
import type { ShortLink, UserProfile } from '../types/index.ts';
import {
  buildLiveRedirectUrl,
  getEffectiveDisplayUrl,
  getEffectiveShortUrl,
} from '../shared/validation.ts';
import { updateShortLink } from '../lib/firestoreService.ts';

interface QrStudioViewProps {
  profile: UserProfile;
  links: ShortLink[];
  selectedLinkId: string;
  onSelectLinkId: (linkId: string) => void;
}

const COLOR_PRESETS = [
  { name: 'Clássico', fg: '#0F172A', bg: '#FFFFFF' },
  { name: 'Cobalto', fg: '#1D4ED8', bg: '#FFFFFF' },
  { name: 'Esmeralda', fg: '#065F46', bg: '#FFFFFF' },
  { name: 'Grafite Invertido', fg: '#F8FAFC', bg: '#0F172A' },
];

export function QrStudioView({
  profile,
  links,
  selectedLinkId,
  onSelectLinkId,
}: QrStudioViewProps) {
  const activeLink =
    links.find((l) => l.id === selectedLinkId) || links[0] || null;

  const [fgColor, setFgColor] = useState(activeLink?.qrForeground || '#0F172A');
  const [bgColor, setBgColor] = useState(activeLink?.qrBackground || '#FFFFFF');
  const [logoMode, setLogoMode] = useState<'none' | 'emblem' | 'custom'>('none');
  const [customLogoDataUrl, setCustomLogoDataUrl] = useState<string>('');
  const [savedNotice, setSavedNotice] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (activeLink) {
      setFgColor(activeLink.qrForeground || '#0F172A');
      setBgColor(activeLink.qrBackground || '#FFFFFF');
    }
  }, [activeLink?.id]);

  const targetUrl = activeLink
    ? getEffectiveShortUrl(activeLink, profile.customDomain)
    : buildLiveRedirectUrl('exemplo');
  const displayShort = activeLink
    ? getEffectiveDisplayUrl(activeLink, profile.customDomain)
    : 'is.gd/exemplo';

  const logoSrc =
    logoMode === 'emblem'
      ? '/src/assets/images/link_smart_emblem_1795803245643.jpg'
      : logoMode === 'custom'
        ? customLogoDataUrl
        : '';

  // Render QR + optional center logo to high-resolution canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    const renderQr = async () => {
      await QRCode.toCanvas(canvas, targetUrl, {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: fgColor,
          light: bgColor,
        },
      });

      if (cancelled || !logoSrc) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        const size = Math.round(canvas.width * 0.22);
        const pad = 10;
        const x = Math.round((canvas.width - size) / 2);
        const y = Math.round((canvas.height - size) / 2);

        ctx.fillStyle = bgColor;
        ctx.beginPath();
        ctx.roundRect(x - pad, y - pad, size + pad * 2, size + pad * 2, 14);
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, size, size, 10);
        ctx.clip();
        ctx.drawImage(img, x, y, size, size);
        ctx.restore();
      };
      img.src = logoSrc;
    };

    void renderQr();
    return () => {
      cancelled = true;
    };
  }, [targetUrl, fgColor, bgColor, logoSrc]);

  const handleUploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomLogoDataUrl(reader.result);
        setLogoMode('custom');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `qrcode-${activeLink?.slug || 'link-smart'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadSvg = async () => {
    const svgString = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: fgColor,
        light: bgColor,
      },
    });
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qrcode-${activeLink?.slug || 'link-smart'}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSaveColorsToLink = async () => {
    if (!activeLink) return;
    await updateShortLink({
      existing: activeLink,
      originalUrl: activeLink.originalUrl,
      slug: activeLink.slug,
      title: activeLink.title,
      description: activeLink.description,
      categoryId: activeLink.categoryId,
      isActive: activeLink.isActive,
      expiresAt: activeLink.expiresAt,
      passwordMode: 'keep',
      qrForeground: fgColor,
      qrBackground: bgColor,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Estúdio de QR Code
        </h2>
        <p className="text-sm text-slate-600 dark:text-purple-200/75">
          Personalize cores, adicione logotipo central com correção de erro nível H e exporte em PNG ou SVG vetorial.
        </p>
      </div>

      {links.length === 0 ? (
        <div className="surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-10 text-center text-sm text-slate-600 dark:text-purple-200/75">
          Crie seu primeiro link no Dashboard para gerar e personalizar QR Codes automaticamente.
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Controls Column */}
          <section className="lg:col-span-7 surface-float border border-purple-200/80 dark:border-purple-400/20 rounded-2xl p-6 space-y-6">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                Selecionar link
              </label>
              <select
                value={activeLink?.id || ''}
                onChange={(e) => onSelectLinkId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:border-fuchsia-400"
              >
                {links.map((l) => (
                  <option key={l.id} value={l.id} className="dark:bg-[#1e1342]">
                    /{l.slug} — {l.title || l.originalUrl}
                  </option>
                ))}
              </select>
            </div>

            {/* Color Customization */}
            <div className="space-y-3 pt-4 border-t border-purple-200/70 dark:border-purple-400/15">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-purple-100">
                <Palette className="w-4 h-4 text-purple-600 dark:text-fuchsia-400" />
                Cores do QR Code
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-purple-200/75 mb-1.5">
                    Cor dos módulos (Frente)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={fgColor}
                      onChange={(e) => setFgColor(e.target.value)}
                      className="w-10 h-9 p-0.5 rounded-lg border border-purple-200 dark:border-purple-400/25 bg-transparent cursor-pointer"
                    />
                    <input
                      type="text"
                      value={fgColor}
                      onChange={(e) => setFgColor(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-500 dark:text-purple-200/75 mb-1.5">
                    Cor de fundo
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={bgColor}
                      onChange={(e) => setBgColor(e.target.value)}
                      className="w-10 h-9 p-0.5 rounded-lg border border-purple-200 dark:border-purple-400/25 bg-transparent cursor-pointer"
                    />
                    <input
                      type="text"
                      value={bgColor}
                      onChange={(e) => setBgColor(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white rounded-xl"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setFgColor(preset.fg);
                      setBgColor(preset.bg);
                    }}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-purple-100 border border-purple-200 dark:border-purple-400/25 bg-white/70 dark:bg-[#2a1c58]/60 hover:bg-purple-50 dark:hover:bg-[#35246b] rounded-xl transition-colors"
                  >
                    <span
                      className="w-3 h-3 rounded-xs border border-slate-300"
                      style={{ backgroundColor: preset.fg }}
                    />
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Center Logo */}
            <div className="space-y-3 pt-4 border-t border-purple-200/70 dark:border-purple-400/15">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-purple-100">
                <ImagePlus className="w-4 h-4 text-purple-600 dark:text-fuchsia-400" />
                Logotipo no centro (PNG)
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setLogoMode('none')}
                  className={`py-2 px-3 text-xs font-semibold rounded-xl border transition-all ${
                    logoMode === 'none'
                      ? 'nav-active-royal border-transparent text-white'
                      : 'border-purple-200 dark:border-purple-400/25 text-slate-600 dark:text-purple-200/80 hover:bg-purple-50 dark:hover:bg-purple-500/15'
                  }`}
                >
                  Sem logo
                </button>
                <button
                  type="button"
                  onClick={() => setLogoMode('emblem')}
                  className={`py-2 px-3 text-xs font-semibold rounded-xl border transition-all ${
                    logoMode === 'emblem'
                      ? 'nav-active-royal border-transparent text-white'
                      : 'border-purple-200 dark:border-purple-400/25 text-slate-600 dark:text-purple-200/80 hover:bg-purple-50 dark:hover:bg-purple-500/15'
                  }`}
                >
                  Emblema Link Smart
                </button>
                <label className="py-2 px-3 text-xs font-semibold rounded-xl border border-purple-200 dark:border-purple-400/25 text-slate-700 dark:text-purple-100 hover:bg-purple-50 dark:hover:bg-purple-500/15 text-center cursor-pointer transition-colors">
                  Enviar imagem
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml,image/webp"
                    onChange={handleUploadLogo}
                    className="hidden"
                  />
                </label>
              </div>

              {logoMode === 'custom' && customLogoDataUrl && (
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-purple-200/80">
                  <span>Logotipo personalizado aplicado no centro</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomLogoDataUrl('');
                      setLogoMode('none');
                    }}
                    className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remover
                  </button>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-purple-200/70 dark:border-purple-400/15 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleSaveColorsToLink}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 border border-purple-200 dark:border-purple-400/25 bg-white dark:bg-[#2a1c58]/80 hover:bg-purple-50 dark:hover:bg-[#35246b] rounded-xl transition-colors"
              >
                {savedNotice && <Check className="w-3.5 h-3.5 text-emerald-500" />}
                {savedNotice ? 'Cores salvas no link' : 'Salvar estilo no link'}
              </button>
              <span className="text-xs text-slate-500 dark:text-purple-200/70">
                Correção de erro Nível H (30%)
              </span>
            </div>
          </section>

          {/* Preview & Export Column */}
          <section className="lg:col-span-5 surface-float border border-purple-200/80 dark:border-purple-400/25 rounded-2xl p-6 flex flex-col items-center text-center">
            <div className="p-4 rounded-2xl border border-purple-200/80 dark:border-purple-400/25 bg-white shadow-lg mb-5">
              <canvas
                ref={canvasRef}
                className="w-[240px] h-[240px] rounded-xl block"
              />
            </div>

            <div className="w-full mb-5">
              <div className="text-base font-mono font-bold text-purple-700 dark:text-fuchsia-300 truncate">
                {displayShort}
              </div>
              {activeLink && (
                <div className="text-xs text-slate-500 dark:text-purple-200/70 truncate mt-0.5">
                  {activeLink.originalUrl}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 w-full">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white nav-active-royal rounded-xl transition-all whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                Baixar PNG
              </button>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white btn-orange-cta rounded-xl whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                Baixar SVG
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
