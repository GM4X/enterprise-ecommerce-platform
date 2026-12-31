import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { MapPin, Package, Plus, ShieldCheck, Trash2, User } from 'lucide-react';
import { useI18n } from '../i18n';
import { apiFetch, ApiClientError, type CustomerAddressDTO } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { MfaGateCard } from './AuthPages';

interface CustomerOrderSummary {
  id: string;
  orderNumber: string;
  trackingToken?: string;
  orderStatus: string;
  paymentStatus: string;
  currency: string;
  totalMinor: number;
  placedAt: string;
}

export function AccountPage() {
  const { t, localize, formatPrice } = useI18n();
  const { user, loading, mfaState } = useAuth();
  const { businessProfile } = useTheme();

  const [tab, setTab] = useState<'profile' | 'addresses' | 'orders'>('profile');
  const [addresses, setAddresses] = useState<CustomerAddressDTO[]>([]);
  const [orders, setOrders] = useState<CustomerOrderSummary[]>([]);
  const [showMfaSetup, setShowMfaSetup] = useState(false);

  const [form, setForm] = useState({
    label: '',
    governorate: '',
    district: '',
    area: '',
    street: '',
    building: '',
    notes: '',
    isDefault: false,
  });
  const [addrError, setAddrError] = useState<string | null>(null);
  const [savingAddr, setSavingAddr] = useState(false);

  const loadAddresses = useCallback(async () => {
    try {
      const res = await apiFetch<{ addresses: CustomerAddressDTO[] }>('/api/v1/account/addresses');
      setAddresses(res.addresses);
    } catch {
      setAddresses([]);
    }
  }, []);

  const loadOrders = useCallback(async () => {
    try {
      const res = await apiFetch<{
        items?: CustomerOrderSummary[];
        orders?: CustomerOrderSummary[];
      }>('/api/v1/orders');
      setOrders(res.items ?? res.orders ?? []);
    } catch {
      setOrders([]);
    }
  }, []);

  useEffect(() => {
    if (user && mfaState === 'verified') {
      void loadAddresses();
      void loadOrders();
    }
  }, [user, mfaState, loadAddresses, loadOrders]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
        Loading...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (mfaState === 'pending_verify' || mfaState === 'pending_setup') {
    return (
      <main className="mx-auto max-w-md px-4 py-12">
        <MfaGateCard />
      </main>
    );
  }

  const handleCreateAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAddr(true);
    setAddrError(null);
    try {
      await apiFetch('/api/v1/account/addresses', {
        method: 'POST',
        body: {
          label: form.label,
          governorate: form.governorate,
          district: form.district,
          area: form.area,
          street: form.street,
          building: form.building || null,
          notes: form.notes || null,
          pinSource: 'none',
          isDefault: form.isDefault,
        },
      });
      setForm({
        label: '',
        governorate: '',
        district: '',
        area: '',
        street: '',
        building: '',
        notes: '',
        isDefault: false,
      });
      await loadAddresses();
    } catch (err) {
      setAddrError(err instanceof ApiClientError ? err.message : 'Failed to save address');
    } finally {
      setSavingAddr(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    await apiFetch(`/api/v1/account/addresses/${id}`, { method: 'DELETE' });
    await loadAddresses();
  };

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <h1 className="text-2xl font-extrabold">{t.account.title}</h1>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3" style={{ borderColor: 'var(--color-border)' }}>
        <button
          type="button"
          onClick={() => setTab('profile')}
          className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold"
          style={{
            backgroundColor: tab === 'profile' ? 'var(--color-primary)' : 'var(--color-surface)',
            color: tab === 'profile' ? '#ffffff' : 'var(--color-text)',
          }}
        >
          <User className="h-4 w-4" />
          <span>{t.account.profileTab}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('addresses')}
          className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold"
          style={{
            backgroundColor: tab === 'addresses' ? 'var(--color-primary)' : 'var(--color-surface)',
            color: tab === 'addresses' ? '#ffffff' : 'var(--color-text)',
          }}
        >
          <MapPin className="h-4 w-4" />
          <span>{t.account.addressesTab} ({addresses.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('orders')}
          className="theme-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold"
          style={{
            backgroundColor: tab === 'orders' ? 'var(--color-primary)' : 'var(--color-surface)',
            color: tab === 'orders' ? '#ffffff' : 'var(--color-text)',
          }}
        >
          <Package className="h-4 w-4" />
          <span>{t.account.ordersTab} ({orders.length})</span>
        </button>
      </div>

      {/* Profile & MFA */}
      {tab === 'profile' && (
        <div className="space-y-6">
          <div
            className="theme-card rounded-2xl border p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <div>
              <div className="text-xs" style={{ color: 'var(--color-muted)' }}>{t.account.fullName}</div>
              <div className="font-bold mt-0.5">{user.fullName}</div>
            </div>
            <div>
              <div className="text-xs" style={{ color: 'var(--color-muted)' }}>{t.account.email}</div>
              <div className="font-mono mt-0.5" dir="ltr">{user.email ?? '—'}</div>
            </div>
            <div>
              <div className="text-xs" style={{ color: 'var(--color-muted)' }}>{t.account.phone}</div>
              <div className="font-mono mt-0.5" dir="ltr">{user.phone ?? '—'}</div>
            </div>
            <div>
              <div className="text-xs" style={{ color: 'var(--color-muted)' }}>{t.account.roles}</div>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {user.roles.map((r) => (
                  <span
                    key={`${r.id}-${r.branchId ?? 'global'}`}
                    className="rounded-full border px-2.5 py-0.5 text-xs font-medium"
                    style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                  >
                    {localize(r.nameEn, r.nameAr)}
                  </span>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-3 border-t" style={{ borderColor: 'var(--color-border)' }}>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5" style={{ color: user.mfaEnabled ? '#059669' : 'var(--color-muted)' }} />
                <span>
                  {t.account.mfaStatus}:{' '}
                  <strong>{user.mfaEnabled ? t.account.mfaEnabled : t.account.mfaDisabled}</strong>
                </span>
              </div>
              {!user.mfaEnabled && !showMfaSetup && (
                <button
                  type="button"
                  onClick={() => setShowMfaSetup(true)}
                  className="theme-btn px-4 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {t.account.enableMfaBtn}
                </button>
              )}
            </div>
          </div>

          {showMfaSetup && !user.mfaEnabled && (
            <MfaGateCard onDone={() => setShowMfaSetup(false)} onCancel={() => setShowMfaSetup(false)} />
          )}
        </div>
      )}

      {/* Addresses CRUD */}
      {tab === 'addresses' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            {addresses.length === 0 ? (
              <div
                className="rounded-xl border p-6 text-center text-sm"
                style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
              >
                {t.account.noAddresses}
              </div>
            ) : (
              addresses.map((addr) => (
                <div
                  key={addr.id}
                  className="theme-card rounded-xl border p-4 flex items-start justify-between gap-3"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <div className="space-y-1 text-xs sm:text-sm">
                    <div className="font-bold flex items-center gap-2">
                      <span>{addr.label}</span>
                      {addr.isDefault && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] text-white"
                          style={{ backgroundColor: 'var(--color-primary)' }}
                        >
                          Default
                        </span>
                      )}
                    </div>
                    <div style={{ color: 'var(--color-muted)' }}>
                      {addr.governorate} — {addr.district} — {addr.area}
                    </div>
                    <div>
                      {addr.street}
                      {addr.building ? `, ${addr.building}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAddress(addr.id)}
                    aria-label={t.account.deleteAddress}
                    className="rounded p-1.5 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleCreateAddress}
            className="theme-card rounded-2xl border p-5 space-y-3"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <h2 className="text-base font-bold flex items-center gap-1.5">
              <Plus className="h-4 w-4" style={{ color: 'var(--color-primary)' }} />
              <span>{t.account.addAddressTitle}</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input
                type="text"
                required
                placeholder={t.account.label}
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                className="rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="text"
                required
                placeholder={t.account.governorate}
                value={form.governorate}
                onChange={(e) => setForm({ ...form, governorate: e.target.value })}
                className="rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="text"
                required
                placeholder={t.account.district}
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                className="rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="text"
                required
                placeholder={t.account.area}
                value={form.area}
                onChange={(e) => setForm({ ...form, area: e.target.value })}
                className="rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="text"
                required
                placeholder={t.account.street}
                value={form.street}
                onChange={(e) => setForm({ ...form, street: e.target.value })}
                className="sm:col-span-2 rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="text"
                placeholder={t.account.building}
                value={form.building}
                onChange={(e) => setForm({ ...form, building: e.target.value })}
                className="rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
              <input
                type="text"
                placeholder={t.account.notes}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              />
            </div>

            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              />
              <span>{t.account.defaultAddress}</span>
            </label>

            {addrError && <div className="text-xs text-red-600">{addrError}</div>}

            <button
              type="submit"
              disabled={savingAddr}
              className="theme-btn w-full py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              {t.account.saveAddress}
            </button>
          </form>
        </div>
      )}

      {/* Orders List */}
      {tab === 'orders' && (
        <div className="space-y-3">
          {orders.length === 0 ? (
            <div
              className="rounded-xl border p-6 text-center text-sm"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-muted)' }}
            >
              {t.account.noOrders}
            </div>
          ) : (
            orders.map((ord) => (
              <div
                key={ord.id}
                className="theme-card rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 text-sm"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div>
                  <div className="font-mono font-bold">{ord.orderNumber}</div>
                  <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                    {ord.orderStatus} • {ord.paymentStatus}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-bold" style={{ color: 'var(--color-primary)' }}>
                    {formatPrice(ord.totalMinor, ord.currency || businessProfile?.defaultCurrency)}
                  </span>
                  <Link
                    to={
                      ord.trackingToken
                        ? `/track?order=${encodeURIComponent(ord.orderNumber)}&token=${encodeURIComponent(ord.trackingToken)}`
                        : `/track?order=${encodeURIComponent(ord.orderNumber)}`
                    }
                    className="theme-btn border px-3 py-1 text-xs font-semibold"
                    style={{ borderColor: 'var(--color-border)' }}
                  >
                    {t.account.trackBtn}
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </main>
  );
}
