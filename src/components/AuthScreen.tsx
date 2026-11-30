import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { ArrowRight, CheckCircle2, ChevronDown, ChevronUp, KeyRound, Lock, Mail, Moon, ShieldCheck, Sun } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase.ts';

interface AuthScreenProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

type AuthTab = 'login' | 'register' | 'reset';

export function AuthScreen({ theme, onToggleTheme }: AuthScreenProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [imgError, setImgError] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Login cancelado antes da conclusão.');
      } else if (code === 'auth/popup-blocked') {
        setError('O navegador bloqueou a janela de login. Permita pop-ups para continuar.');
      } else {
        setError('Não foi possível autenticar com Google. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);

    try {
      if (tab === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else if (tab === 'register') {
        if (password.length < 6) {
          setError('A senha deve conter pelo menos 6 caracteres.');
          setLoading(false);
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim() });
        }
        await sendEmailVerification(cred.user).catch(() => {});
        setInfo('Conta criada. Enviamos um link de confirmação para o seu e-mail.');
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setInfo('Instruções de recuperação de senha enviadas para o seu e-mail.');
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'O login por E-mail/Senha não está ativado no seu Firebase Console. Clique em "Continuar com Google" acima para entrar agora mesmo, ou ative "E-mail/senha" em Firebase Console → Authentication → Sign-in method.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setError('E-mail ou senha inválidos. Verifique suas credenciais.');
      } else if (code === 'auth/email-already-in-use') {
        setError('Este e-mail já está cadastrado. Faça login ou recupere sua senha.');
      } else if (code === 'auth/invalid-email') {
        setError('Formato de e-mail inválido.');
      } else {
        setError('Falha na autenticação. Tente novamente ou use sua conta Google.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen app-canvas text-slate-900 dark:text-slate-100 grid lg:grid-cols-12">
      {/* Left Brand & Editorial Showcase */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-12 bg-[#160d32] text-slate-50 relative overflow-hidden">
        {!imgError ? (
          <img
            src="/src/assets/images/auth_editorial_visual_1795803245556.jpg"
            alt="Arquitetura moderna LINK SMART"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-30 mix-blend-luminosity"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#160d32] via-[#2b155e] to-[#4c1d95]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#120b29]/95 via-[#24124d]/70 to-[#160d32]/65" />

        <div className="relative z-10 flex items-center gap-3">
          {!logoError ? (
            <img
              src="/src/assets/images/link_smart_emblem_1795803245643.jpg"
              alt="LINK SMART"
              referrerPolicy="no-referrer"
              onError={() => setLogoError(true)}
              className="w-9 h-9 rounded-xl object-cover bg-white p-0.5 shadow-lg shadow-fuchsia-500/30"
            />
          ) : (
            <div className="w-9 h-9 rounded-xl nav-active-royal flex items-center justify-center font-bold text-white text-sm">
              LS
            </div>
          )}
          <span className="text-lg font-extrabold tracking-tight text-white">
            LINK <span className="text-fuchsia-300">SMART</span>
          </span>
        </div>

        <div className="relative z-10 max-w-xl">
          <h1 className="text-4xl xl:text-5xl font-bold tracking-tight text-white leading-[1.12] [text-wrap:balance] mb-6">
            Links curtos com controle absoluto, rastreamento preciso e automação real.
          </h1>
          <p className="text-base text-purple-100/80 leading-relaxed mb-10">
            Transforme URLs extensas em endereços memoráveis com redirecionamento HTTP instantâneo,
            QR Codes personalizáveis, webhooks assinados e conformidade nativa com a LGPD.
          </p>

          <div className="grid grid-cols-3 gap-6 pt-8 border-t border-purple-300/20">
            <div>
              <div className="text-2xl font-bold font-mono tabular-nums text-fuchsia-300">302</div>
              <div className="text-xs text-purple-100/75 mt-1">Redirecionamento HTTP real com cache</div>
            </div>
            <div>
              <div className="text-2xl font-bold font-mono tabular-nums text-sky-300">HMAC</div>
              <div className="text-xs text-purple-100/75 mt-1">Webhooks assinados em tempo real</div>
            </div>
            <div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-300">LGPD</div>
              <div className="text-xs text-purple-100/75 mt-1">Minimização e anonimização de IP</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-3 text-xs text-purple-200/70">
          <span>LINK SMART</span>
          <span aria-hidden="true">·</span>
          <span>Encurtador e Gerenciador de Links</span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 lg:hidden">
            {!logoError ? (
              <img
                src="/src/assets/images/link_smart_emblem_1795803245643.jpg"
                alt="LINK SMART"
                referrerPolicy="no-referrer"
                onError={() => setLogoError(true)}
                className="w-8 h-8 rounded-xl object-cover border border-purple-200 dark:border-purple-400/25"
              />
            ) : (
              <div className="w-8 h-8 rounded-xl nav-active-royal flex items-center justify-center font-bold text-white text-xs">
                LS
              </div>
            )}
            <span className="text-base font-extrabold tracking-tight">LINK SMART</span>
          </div>
          <div className="hidden lg:block" />
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-purple-100 hover:text-slate-900 dark:hover:text-white border border-purple-200 dark:border-purple-400/25 rounded-xl bg-white dark:bg-[#2a1c58]/85 transition-colors whitespace-nowrap"
            aria-label="Alternar tema claro e escuro"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-300" /> : <Moon className="w-3.5 h-3.5 text-purple-600" />}
            {theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-8">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mb-2">
            {tab === 'login'
              ? 'Acesse seu painel'
              : tab === 'register'
                ? 'Crie sua conta gratuita'
                : 'Recuperar senha'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-purple-200/75 mb-8">
            {tab === 'login'
              ? 'Gerencie seus links curtos, QR Codes e métricas de acesso em um só lugar.'
              : tab === 'register'
                ? 'Comece a encurtar, personalizar e acompanhar seus links em segundos.'
                : 'Informe seu e-mail cadastrado para receber o link de redefinição.'}
          </p>

          {/* Primary Google Sign-In (Ready immediately, zero extra config) */}
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-3 px-4 py-3.5 text-sm font-bold text-white btn-orange-cta rounded-xl transition-all disabled:opacity-60"
          >
            <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
            </span>
            Continuar com Google
          </button>

          <p className="mt-2.5 text-center text-xs text-slate-500 dark:text-purple-200/70">
            Acesso imediato com sua conta Google — não exige nenhuma credencial extra.
          </p>

          {error && !showEmailForm && (
            <div className="mt-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/40 text-xs text-rose-700 dark:text-rose-200 leading-relaxed">
              {error}
            </div>
          )}

          <div className="mt-6">
            <button
              type="button"
              onClick={() => {
                setShowEmailForm((prev) => !prev);
                setError('');
                setInfo('');
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-slate-600 dark:text-purple-200/80 hover:text-slate-900 dark:hover:text-white border border-purple-200 dark:border-purple-400/20 rounded-xl bg-white/60 dark:bg-[#22154b]/70 transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-purple-500 dark:text-purple-300" />
              {showEmailForm ? 'Ocultar opções de e-mail e senha' : 'Usar e-mail e senha (opcional)'}
              {showEmailForm ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {showEmailForm && (
            <div className="mt-5 pt-5 border-t border-purple-200 dark:border-purple-400/20">
              {/* Segmented Mode Control */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-purple-50 dark:bg-[#190f3a]/85 border border-purple-200 dark:border-purple-400/20 rounded-xl mb-5">
                {(['login', 'register', 'reset'] as AuthTab[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setTab(item);
                      setError('');
                      setInfo('');
                    }}
                    className={`py-1.5 px-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                      tab === item
                        ? 'nav-active-royal text-white'
                        : 'text-slate-600 dark:text-purple-200/75 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item === 'login' ? 'Entrar' : item === 'register' ? 'Cadastrar' : 'Recuperar'}
                  </button>
                ))}
              </div>

              {error && (
                <div className="mb-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/40 text-xs text-rose-700 dark:text-rose-200 leading-relaxed">
                  {error}
                </div>
              )}

              {info && (
                <div className="mb-4 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-500/40 text-xs text-emerald-700 dark:text-emerald-200 flex items-start gap-2 leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{info}</span>
                </div>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-4">
                {tab === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                      Nome completo
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Seu nome ou empresa"
                      className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                    E-mail corporativo ou pessoal
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-purple-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@empresa.com.br"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
                    />
                  </div>
                </div>

                {tab !== 'reset' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-purple-100/90 mb-1.5">
                      Senha
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-purple-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mínimo de 6 caracteres"
                        className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white dark:bg-[#2a1c58]/85 border border-purple-200 dark:border-purple-400/25 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-purple-300/45 rounded-xl focus:outline-none focus:border-fuchsia-400"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white nav-active-royal rounded-xl disabled:opacity-60"
                >
                  {tab === 'reset' ? (
                    <>
                      <KeyRound className="w-4 h-4" />
                      Enviar link de recuperação
                    </>
                  ) : (
                    <>
                      {tab === 'login' ? 'Entrar com e-mail' : 'Criar conta'}
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-purple-200/70">
          <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
          <span>Dados isolados por usuário · Conformidade com LGPD</span>
        </div>
      </div>
    </div>
  );
}
