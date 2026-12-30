import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { useI18n } from '../i18n';
import { ApiClientError } from '../lib/api';
import { useAuth } from '../lib/auth';

export function MfaGateCard({ onDone }: { onDone?: () => void }) {
  const { t } = useI18n();
  const { user, mfaState, setupMfa, enableMfa, verifyMfa, recoverMfa } = useAuth();
  const navigate = useNavigate();

  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [setupData, setSetupData] = useState<{ secretBase32: string; otpauthUri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = () => {
    if (onDone) onDone();
    else navigate('/account');
  };

  if (recoveryCodes) {
    return (
      <div
        className="theme-card rounded-2xl border p-6 space-y-4"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <h2 className="text-lg font-bold">{t.auth.mfaRecoveryCodesTitle}</h2>
        <div className="grid grid-cols-2 gap-2 font-mono text-xs">
          {recoveryCodes.map((rc) => (
            <div
              key={rc}
              className="rounded border px-3 py-2 text-center"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
            >
              {rc}
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={finish}
          className="theme-btn w-full py-2.5 text-sm font-semibold text-white"
          style={{ backgroundColor: 'var(--color-primary)' }}
        >
          {t.auth.mfaContinueBtn}
        </button>
      </div>
    );
  }

  if (mfaState === 'pending_setup' || (!user?.mfaEnabled && setupData)) {
    return (
      <div
        className="theme-card rounded-2xl border p-6 space-y-4"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
          <h2 className="text-lg font-bold">{t.auth.mfaSetupTitle}</h2>
        </div>
        <p className="text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
          {t.auth.mfaSetupSubtitle}
        </p>

        {!setupData ? (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const res = await setupMfa();
                setSetupData(res);
              } catch (err) {
                setError(err instanceof ApiClientError ? err.message : 'Failed to initialize MFA');
              } finally {
                setBusy(false);
              }
            }}
            className="theme-btn w-full py-2.5 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {t.auth.mfaGenerateBtn}
          </button>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                const res = await enableMfa(code.trim());
                setRecoveryCodes(res.recoveryCodes);
              } catch (err) {
                setError(err instanceof ApiClientError ? err.message : 'Invalid code');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div className="rounded-lg border p-3 text-xs space-y-2" style={{ borderColor: 'var(--color-border)' }}>
              <div>
                <div className="font-semibold">{t.auth.mfaSecretLabel}</div>
                <div className="mt-1 font-mono break-all select-all" dir="ltr">
                  {setupData.secretBase32}
                </div>
              </div>
              <div>
                <div className="font-semibold">{t.auth.mfaOtpUriLabel}</div>
                <div className="mt-1 font-mono text-[11px] break-all select-all" dir="ltr">
                  {setupData.otpauthUri}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">{t.auth.mfaCodeLabel}</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                dir="ltr"
                className="w-full rounded-lg border px-3 py-2 text-sm font-mono"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
            </div>

            {error && <div className="text-xs text-red-600">{error}</div>}

            <button
              type="submit"
              disabled={busy}
              className="theme-btn w-full py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              {t.auth.mfaEnableBtn}
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div
      className="theme-card rounded-2xl border p-6 space-y-4"
      style={{ borderColor: 'var(--color-border)' }}
    >
      <div className="flex items-center gap-2">
        <KeyRound className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
        <h2 className="text-lg font-bold">{t.auth.mfaVerifyTitle}</h2>
      </div>
      <p className="text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
        {t.auth.mfaVerifySubtitle}
      </p>

      {!useRecovery ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await verifyMfa(code.trim());
              finish();
            } catch (err) {
              setError(err instanceof ApiClientError ? err.message : 'Verification failed');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.mfaCodeLabel}</label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
              dir="ltr"
              className="w-full rounded-lg border px-3 py-2 text-sm font-mono"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>
          {error && <div className="text-xs text-red-600">{error}</div>}
          <button
            type="submit"
            disabled={busy}
            className="theme-btn w-full py-2.5 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {t.auth.mfaVerifyBtn}
          </button>
        </form>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await recoverMfa(recoveryCode.trim());
              finish();
            } catch (err) {
              setError(err instanceof ApiClientError ? err.message : 'Invalid recovery code');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.mfaRecoveryLabel}</label>
            <input
              type="text"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border px-3 py-2 text-sm font-mono"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>
          {error && <div className="text-xs text-red-600">{error}</div>}
          <button
            type="submit"
            disabled={busy}
            className="theme-btn w-full py-2.5 text-sm font-semibold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {t.auth.mfaRecoverBtn}
          </button>
        </form>
      )}

      <button
        type="button"
        onClick={() => {
          setUseRecovery((v) => !v);
          setError(null);
        }}
        className="text-xs font-semibold hover:underline"
        style={{ color: 'var(--color-primary)' }}
      >
        {t.auth.mfaUseRecovery}
      </button>
    </div>
  );
}

export function LoginPage() {
  const { t } = useI18n();
  const { user, mfaState, login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user && (mfaState === 'pending_verify' || mfaState === 'pending_setup')) {
    return (
      <main className="mx-auto max-w-md px-4 py-12">
        <MfaGateCard onDone={() => navigate('/account')} />
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const loggedIn = await login(identifier.trim(), password);
      if (loggedIn.mfaState === 'verified') {
        navigate('/account');
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <div
        className="theme-card rounded-2xl border p-6 sm:p-8 space-y-5"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div className="space-y-1">
          <h1 className="text-xl font-extrabold flex items-center gap-2">
            <Lock className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
            <span>{t.auth.loginTitle}</span>
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
            {t.auth.loginSubtitle}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.identifierLabel}</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.passwordLabel}</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="theme-btn w-full py-2.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {t.auth.signInBtn}
          </button>
        </form>

        <div className="text-center text-xs" style={{ color: 'var(--color-muted)' }}>
          {t.auth.noAccount}{' '}
          <Link to="/register" className="font-semibold hover:underline" style={{ color: 'var(--color-primary)' }}>
            {t.auth.registerLink}
          </Link>
        </div>
      </div>
    </main>
  );
}

export function RegisterPage() {
  const { locale, t } = useI18n();
  const { register } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [preferredLocale, setPreferredLocale] = useState<'ar' | 'en'>(locale);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await register({
        fullName: fullName.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        password,
        preferredLocale,
      });
      navigate('/account');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <div
        className="theme-card rounded-2xl border p-6 sm:p-8 space-y-5"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div className="space-y-1">
          <h1 className="text-xl font-extrabold flex items-center gap-2">
            <UserPlus className="h-5 w-5" style={{ color: 'var(--color-primary)' }} />
            <span>{t.auth.registerTitle}</span>
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--color-muted)' }}>
            {t.auth.registerSubtitle}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.fullNameLabel}</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.emailLabel}</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.phoneLabel}</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.passwordLabel}</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              dir="ltr"
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">{t.auth.preferredLocaleLabel}</label>
            <select
              value={preferredLocale}
              onChange={(e) => setPreferredLocale(e.target.value as 'ar' | 'en')}
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </select>
          </div>

          {error && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="theme-btn w-full py-2.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {t.auth.createAccountBtn}
          </button>
        </form>

        <div className="text-center text-xs" style={{ color: 'var(--color-muted)' }}>
          {t.auth.haveAccount}{' '}
          <Link to="/login" className="font-semibold hover:underline" style={{ color: 'var(--color-primary)' }}>
            {t.auth.signInLink}
          </Link>
        </div>
      </div>
    </main>
  );
}
