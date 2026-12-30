import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch, type BranchDTO } from '../../lib/api';
import { useI18n } from '../../i18n';
import { formatApiError, PanelCard, StatusAlert } from './AdminUiShared';

interface DeliveryZoneRow {
  id: string;
  branchId?: string;
  branch_id?: string;
  nameEn?: string;
  name_en?: string;
  nameAr?: string;
  name_ar?: string;
  governorate?: string | null;
  district?: string | null;
  area?: string | null;
  radiusKm?: number | null;
  radius_km?: number | null;
  isActive?: boolean | number;
  is_active?: boolean | number;
}

interface DeliveryRuleRow {
  id: string;
  branchId?: string;
  branch_id?: string;
  zoneId?: string | null;
  zone_id?: string | null;
  ruleType?: string;
  rule_type?: string;
  baseFeeMinor?: number;
  base_fee_minor?: number;
  freeAboveMinor?: number | null;
  free_above_minor?: number | null;
  urgentSurchargeMinor?: number;
  urgent_surcharge_minor?: number;
  priority?: number;
}

export function DeliveryRulesPanel({ branches }: { branches: BranchDTO[] }) {
  const { localize, formatPrice } = useI18n();
  const [zones, setZones] = useState<DeliveryZoneRow[]>([]);
  const [rules, setRules] = useState<DeliveryRuleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [zoneForm, setZoneForm] = useState({
    branchId: '',
    nameEn: '',
    nameAr: '',
    governorate: '',
    district: '',
    area: '',
  });

  const [ruleForm, setRuleForm] = useState({
    branchId: '',
    zoneId: '',
    ruleType: 'flat' as 'flat' | 'distance_per_km' | 'weight_tiered' | 'free_threshold',
    baseFeeMinor: '500',
    freeAboveMinor: '10000',
    urgentSurchargeMinor: '300',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsForbidden(false);
    try {
      const [zRes, rRes] = await Promise.all([
        apiFetch<{ zones?: DeliveryZoneRow[]; deliveryZones?: DeliveryZoneRow[] }>('/api/v1/admin/delivery-zones'),
        apiFetch<{ rules?: DeliveryRuleRow[]; deliveryRules?: DeliveryRuleRow[] }>('/api/v1/admin/delivery-rules'),
      ]);
      setZones(zRes.zones ?? zRes.deliveryZones ?? []);
      setRules(rRes.rules ?? rRes.deliveryRules ?? []);
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    } finally {
      setLoading(false);
    }
  }, [localize]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const branchId = zoneForm.branchId || branches[0]?.id;
    try {
      await apiFetch('/api/v1/admin/delivery-zones', {
        method: 'POST',
        body: {
          branchId,
          branch_id: branchId,
          nameEn: zoneForm.nameEn,
          name_en: zoneForm.nameEn,
          nameAr: zoneForm.nameAr,
          name_ar: zoneForm.nameAr,
          governorate: zoneForm.governorate || null,
          district: zoneForm.district || null,
          area: zoneForm.area || null,
          isActive: true,
        },
      });
      setZoneForm({ branchId: '', nameEn: '', nameAr: '', governorate: '', district: '', area: '' });
      await load();
      setSuccess(localize('Delivery zone created.', 'تم إنشاء نطاق التوصيل.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const branchId = ruleForm.branchId || branches[0]?.id;
    try {
      await apiFetch('/api/v1/admin/delivery-rules', {
        method: 'POST',
        body: {
          branchId,
          branch_id: branchId,
          zoneId: ruleForm.zoneId || null,
          zone_id: ruleForm.zoneId || null,
          ruleType: ruleForm.ruleType,
          rule_type: ruleForm.ruleType,
          baseFeeMinor: Number(ruleForm.baseFeeMinor || 0),
          base_fee_minor: Number(ruleForm.baseFeeMinor || 0),
          freeAboveMinor: ruleForm.freeAboveMinor ? Number(ruleForm.freeAboveMinor) : null,
          free_above_minor: ruleForm.freeAboveMinor ? Number(ruleForm.freeAboveMinor) : null,
          urgentSurchargeMinor: Number(ruleForm.urgentSurchargeMinor || 0),
          urgent_surcharge_minor: Number(ruleForm.urgentSurchargeMinor || 0),
          isActive: true,
        },
      });
      await load();
      setSuccess(localize('Delivery rule created.', 'تم إنشاء قاعدة تسعير التوصيل.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleDeleteZone = async (id: string) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/delivery-zones/${id}`, { method: 'DELETE' });
      await load();
      setSuccess(localize('Delivery zone deleted.', 'تم حذف نطاق التوصيل.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  const handleDeleteRule = async (id: string) => {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/v1/admin/delivery-rules/${id}`, { method: 'DELETE' });
      await load();
      setSuccess(localize('Delivery rule deleted.', 'تم حذف قاعدة التوصيل.'));
    } catch (err) {
      const parsed = formatApiError(err, localize);
      setError(parsed.message);
      setIsForbidden(parsed.isForbidden);
    }
  };

  return (
    <div className="space-y-5">
      <StatusAlert error={error} success={success} isForbidden={isForbidden} onDismiss={() => { setError(null); setSuccess(null); }} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <PanelCard title={localize('Delivery Zones', 'نطاقات التوصيل')}>
          {loading ? (
            <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{localize('Loading...', 'جارٍ التحميل...')}</p>
          ) : (
            <div className="space-y-2">
              {zones.map((z) => (
                <div key={z.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'var(--color-border)' }}>
                  <div>
                    <div className="font-semibold">{localize(z.nameEn ?? z.name_en, z.nameAr ?? z.name_ar)}</div>
                    <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                      {[z.governorate, z.district, z.area].filter(Boolean).join(' / ') || 'Geofence'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteZone(z.id)}
                    className="text-xs text-red-600 hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {localize('Delete', 'حذف')}
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleCreateZone} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
            <select
              value={zoneForm.branchId || branches[0]?.id || ''}
              onChange={(e) => setZoneForm({ ...zoneForm, branchId: e.target.value })}
              className="sm:col-span-2 rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.code} — {localize(b.nameEn, b.nameAr)}</option>
              ))}
            </select>
            <input
              required
              placeholder={localize('Zone Name (EN)', 'اسم النطاق (إنجليزي)')}
              value={zoneForm.nameEn}
              onChange={(e) => setZoneForm({ ...zoneForm, nameEn: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              required
              placeholder={localize('Zone Name (AR)', 'اسم النطاق (عربي)')}
              value={zoneForm.nameAr}
              onChange={(e) => setZoneForm({ ...zoneForm, nameAr: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              placeholder={localize('Governorate', 'المحافظة')}
              value={zoneForm.governorate}
              onChange={(e) => setZoneForm({ ...zoneForm, governorate: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              placeholder={localize('District', 'المديرية')}
              value={zoneForm.district}
              onChange={(e) => setZoneForm({ ...zoneForm, district: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <button
              type="submit"
              className="sm:col-span-2 theme-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="h-4 w-4" />
              {localize('Add Delivery Zone', 'إضافة نطاق توصيل')}
            </button>
          </form>
        </PanelCard>

        <PanelCard title={localize('Delivery Pricing Rules', 'قواعد تسعير التوصيل')}>
          <div className="space-y-2">
            {rules.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm" style={{ borderColor: 'var(--color-border)' }}>
                <div>
                  <div className="font-semibold font-mono text-xs">{r.ruleType ?? r.rule_type}</div>
                  <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                    {localize('Base', 'الأساسي')}: {formatPrice(Number(r.baseFeeMinor ?? r.base_fee_minor ?? 0))} |{' '}
                    {localize('Urgent', 'مستعجل')}: {formatPrice(Number(r.urgentSurchargeMinor ?? r.urgent_surcharge_minor ?? 0))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteRule(r.id)}
                  className="text-xs text-red-600 hover:underline inline-flex items-center gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {localize('Delete', 'حذف')}
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateRule} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
            <select
              value={ruleForm.branchId || branches[0]?.id || ''}
              onChange={(e) => setRuleForm({ ...ruleForm, branchId: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.code} — {localize(b.nameEn, b.nameAr)}</option>
              ))}
            </select>
            <select
              value={ruleForm.ruleType}
              onChange={(e) => setRuleForm({ ...ruleForm, ruleType: e.target.value as 'flat' | 'distance_per_km' | 'weight_tiered' | 'free_threshold' })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            >
              <option value="flat">Flat</option>
              <option value="distance_per_km">Distance / km</option>
              <option value="weight_tiered">Weight Tiered</option>
              <option value="free_threshold">Free Threshold</option>
            </select>
            <input
              type="number"
              min={0}
              placeholder={localize('Base Fee (minor)', 'الرسوم الأساسية')}
              value={ruleForm.baseFeeMinor}
              onChange={(e) => setRuleForm({ ...ruleForm, baseFeeMinor: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <input
              type="number"
              min={0}
              placeholder={localize('Free Above (minor)', 'شحن مجاني فوق')}
              value={ruleForm.freeAboveMinor}
              onChange={(e) => setRuleForm({ ...ruleForm, freeAboveMinor: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
            />
            <button
              type="submit"
              className="sm:col-span-2 theme-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              <Plus className="h-4 w-4" />
              {localize('Add Delivery Rule', 'إضافة قاعدة توصيل')}
            </button>
          </form>
        </PanelCard>
      </div>
    </div>
  );
}
