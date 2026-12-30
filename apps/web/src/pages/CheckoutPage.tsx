import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  MapPin,
  PackageCheck,
  ShieldCheck,
  Store,
  Truck,
  Zap,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiFetch, ApiClientError, type CustomerAddressDTO } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { MapPinPicker } from '../components/checkout/MapPinPicker';
import { PaymentSelector } from '../components/checkout/PaymentSelector';
import { ReceiptUploader } from '../components/checkout/ReceiptUploader';
import type {
  CartDTO,
  FulfillmentType,
  PaymentMethodDTO,
  PlaceOrderResponseDTO,
  PricingQuoteDTO,
  ShippingAddressForm,
} from '../components/checkout/types';

function createClientIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `chk-${crypto.randomUUID()}`;
  }
  return `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CheckoutPage() {
  const { localize, formatPrice } = useI18n();
  const { user } = useAuth();
  const { branches, selectedBranchId, setSelectedBranchId, businessProfile } = useTheme();
  const currency = businessProfile?.defaultCurrency ?? 'USD';

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [cart, setCart] = useState<CartDTO | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodDTO[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddressDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Fulfillment & Contact
  const [branchId, setBranchId] = useState<string>('');
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>('delivery');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');

  // Step 2: Address & Map Pin
  const [address, setAddress] = useState<ShippingAddressForm>({
    governorate: 'Sanaa',
    district: 'Al-Sabeen',
    area: 'Hadda',
    street: '',
    building: '',
    notes: '',
    latitude: null,
    longitude: null,
    pinSource: 'none',
  });
  const [isUrgent, setIsUrgent] = useState(false);

  // Step 3: Quote & Loyalty
  const [couponCode, setCouponCode] = useState('');
  const [redeemLoyaltyPoints, setRedeemLoyaltyPoints] = useState(0);
  const [quote, setQuote] = useState<PricingQuoteDTO | null>(null);
  const [quoting, setQuoting] = useState(false);

  // Step 4: Payment & Order Submission
  const [selectedPaymentCode, setSelectedPaymentCode] = useState('cod');
  const [placing, setPlacing] = useState(false);
  const [idempotencyKey] = useState<string>(() => createClientIdempotencyKey());
  const [orderResult, setOrderResult] = useState<PlaceOrderResponseDTO | null>(null);

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === branchId) ?? branches[0] ?? null,
    [branches, branchId]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    const load = async () => {
      try {
        const qs = selectedBranchId ? `?branchId=${encodeURIComponent(selectedBranchId)}` : '';
        const [cartRes, pmRes] = await Promise.all([
          apiFetch<{ cart: CartDTO }>(`/api/v1/cart${qs}`),
          apiFetch<{ paymentMethods: PaymentMethodDTO[] }>('/api/v1/payment-methods'),
        ]);
        if (!active) return;
        setCart(cartRes.cart);
        const effBranch = selectedBranchId || cartRes.cart.branchId || branches[0]?.id || '';
        setBranchId(effBranch);
        if (cartRes.cart.couponCode) setCouponCode(cartRes.cart.couponCode);

        setPaymentMethods(pmRes.paymentMethods);
        if (pmRes.paymentMethods.length > 0) {
          setSelectedPaymentCode(pmRes.paymentMethods[0]!.code);
        }

        if (user) {
          setGuestName(user.fullName);
          setGuestPhone(user.phone ?? '');
          setGuestEmail(user.email ?? '');
          const addrRes = await apiFetch<{ addresses: CustomerAddressDTO[] }>(
            '/api/v1/account/addresses'
          ).catch(() => ({ addresses: [] }));
          if (!active) return;
          setSavedAddresses(addrRes.addresses);
          const def = addrRes.addresses.find((a) => a.isDefault) ?? addrRes.addresses[0];
          if (def) {
            setAddress({
              governorate: def.governorate,
              district: def.district,
              area: def.area,
              street: def.street,
              building: def.building ?? '',
              notes: def.notes ?? '',
              latitude: def.latitude,
              longitude: def.longitude,
              pinSource: def.pinSource,
            });
          }
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : localize('Failed to initialize checkout.', 'تعذر تهيئة صفحة إتمام الطلب.')
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [user, selectedBranchId, branches, localize]);

  const fetchServerQuote = useCallback(async () => {
    if (!branchId) return null;
    setQuoting(true);
    setError(null);
    try {
      const res = await apiFetch<{ quote: PricingQuoteDTO }>('/api/v1/checkout/quote', {
        method: 'POST',
        body: {
          branchId,
          fulfillmentType,
          address: {
            governorate: address.governorate,
            district: address.district,
            area: address.area,
            street: address.street,
            building: address.building || null,
            notes: address.notes || null,
            latitude: address.latitude,
            longitude: address.longitude,
            pinSource: address.pinSource,
          },
          couponCode: couponCode.trim() || null,
          redeemLoyaltyPoints,
          isUrgent,
        },
      });
      setQuote(res.quote);
      return res.quote;
    } catch (err) {
      setQuote(null);
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Unable to calculate delivery & order quote.', 'تعذر احتساب تسعيرة التوصيل والطلب.')
      );
      return null;
    } finally {
      setQuoting(false);
    }
  }, [branchId, fulfillmentType, address, couponCode, redeemLoyaltyPoints, isUrgent, localize]);

  const handleGoToStep = async (nextStep: 1 | 2 | 3 | 4) => {
    setError(null);
    if (nextStep >= 2 && !user) {
      if (!guestName.trim() || (!guestPhone.trim() && !guestEmail.trim())) {
        setError(
          localize(
            'Please provide your full name and phone or email.',
            'يرجى إدخال الاسم الكامل ورقم الهاتف أو البريد الإلكتروني.'
          )
        );
        return;
      }
    }

    if (nextStep >= 3 && fulfillmentType === 'delivery') {
      const hasAddress = Boolean(
        address.governorate.trim() && address.district.trim() && address.street.trim()
      );
      const hasPin =
        address.pinSource !== 'none' && address.latitude !== null && address.longitude !== null;
      if (!hasAddress && !hasPin) {
        setError(
          localize(
            'Please enter delivery address details or place a pin on the map.',
            'يرجى إدخال تفاصيل عنوان التوصيل أو تحديد دبوس الموقع على الخريطة.'
          )
        );
        return;
      }
    }

    if (nextStep >= 3) {
      const q = await fetchServerQuote();
      if (!q) return;
    }

    setStep(nextStep);
  };

  const handlePlaceOrder = async () => {
    setPlacing(true);
    setError(null);
    try {
      const res = await apiFetch<PlaceOrderResponseDTO>('/api/v1/checkout/place-order', {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
        body: {
          branchId,
          fulfillmentType,
          address: {
            governorate: address.governorate,
            district: address.district,
            area: address.area,
            street: address.street,
            building: address.building || null,
            notes: address.notes || null,
            latitude: address.latitude,
            longitude: address.longitude,
            pinSource: address.pinSource,
          },
          couponCode: couponCode.trim() || null,
          redeemLoyaltyPoints,
          isUrgent,
          paymentMethodCode: selectedPaymentCode,
          guestName: guestName.trim() || null,
          guestEmail: guestEmail.trim() || null,
          guestPhone: guestPhone.trim() || null,
          idempotencyKey,
        },
      });
      setOrderResult(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : localize('Order placement failed.', 'فشل إرسال الطلب.')
      );
    } finally {
      setPlacing(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
        {localize('Loading checkout...', 'جاري تحميل صفحة إتمام الطلب...')}
      </div>
    );
  }

  // Order Confirmation View
  if (orderResult) {
    const { order, paymentTransaction, paymentInstructions } = orderResult;
    const trackUrl = `/track?order=${encodeURIComponent(order.orderNumber)}&token=${encodeURIComponent(
      order.trackingToken
    )}`;

    return (
      <main className="mx-auto max-w-3xl px-4 py-10 space-y-6">
        <div
          data-testid="order-confirmation-card"
          className="theme-card rounded-2xl border p-6 sm:p-8 space-y-5"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <div className="flex items-center gap-3">
            <span
              className="flex h-12 w-12 items-center justify-center rounded-full text-white"
              style={{ backgroundColor: '#059669' }}
            >
              <CheckCircle2 className="h-7 w-7" />
            </span>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold">
                {localize('Order Placed Successfully!', 'تم استلام طلبك بنجاح!')}
              </h1>
              <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                {localize(
                  'Keep your order number and tracking token to track status or upload transfer slips.',
                  'احتفظ برقم الطلب ورمز التتبع لمتابعة حالة الطلب أو إرفاق إيصال التحويل.'
                )}
              </p>
            </div>
          </div>

          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border p-4 text-xs"
            style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
          >
            <div>
              <div style={{ color: 'var(--color-muted)' }}>
                {localize('Order Number', 'رقم الطلب')}
              </div>
              <div data-testid="confirmed-order-number" className="font-mono text-base font-extrabold">
                {order.orderNumber}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--color-muted)' }}>
                {localize('Tracking Token', 'رمز التتبع')}
              </div>
              <div data-testid="confirmed-tracking-token" className="font-mono text-xs font-bold break-all">
                {order.trackingToken}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--color-muted)' }}>
                {localize('Order / Payment Status', 'حالة الطلب / الدفع')}
              </div>
              <div className="font-semibold">
                {order.orderStatus} • {paymentTransaction.status}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--color-muted)' }}>
                {localize('Total Amount', 'المبلغ الإجمالي')}
              </div>
              <div className="text-base font-extrabold" style={{ color: 'var(--color-primary)' }}>
                {formatPrice(order.totalMinor, order.currency)}
              </div>
            </div>
          </div>

          {/* Manual Transfer Instructions & Immediate Receipt Upload */}
          {paymentInstructions.requiresReceiptUpload &&
            paymentTransaction.status === 'awaiting_transfer' && (
              <div className="space-y-4">
                <div
                  className="rounded-xl border p-4 text-xs space-y-1.5"
                  style={{ borderColor: 'var(--color-primary)', backgroundColor: 'var(--color-bg)' }}
                >
                  <div className="font-bold text-sm">
                    {localize('Complete Your Transfer', 'أكمل التحويل المالي')} ({paymentInstructions.providerCode.toUpperCase()})
                  </div>
                  {paymentInstructions.accountNumber && (
                    <div>
                      {localize('Account / Wallet:', 'رقم الحساب / المحفظة:')}{' '}
                      <strong className="font-mono">{paymentInstructions.accountNumber}</strong>
                    </div>
                  )}
                  {paymentInstructions.accountHolderName && (
                    <div>
                      {localize('Account Holder:', 'صاحب الحساب:')}{' '}
                      <strong>{paymentInstructions.accountHolderName}</strong>
                    </div>
                  )}
                  <p style={{ color: 'var(--color-muted)' }}>
                    {localize(paymentInstructions.instructionsEn, paymentInstructions.instructionsAr)}
                  </p>
                </div>

                <ReceiptUploader
                  txId={paymentTransaction.id}
                  orderNumber={order.orderNumber}
                  trackingToken={order.trackingToken}
                  onSubmitted={(updatedTx) => {
                    setOrderResult((prev) =>
                      prev
                        ? {
                            ...prev,
                            paymentTransaction: updatedTx,
                            order: { ...prev.order, paymentStatus: updatedTx.status },
                          }
                        : prev
                    );
                  }}
                />
              </div>
            )}

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              to={trackUrl}
              className="theme-btn px-5 py-2.5 text-sm font-bold text-white"
              style={{ backgroundColor: 'var(--color-primary)' }}
            >
              {localize('Open Live Order Tracker', 'فتح صفحة تتبع الطلب')}
            </Link>
            <Link
              to="/"
              className="theme-btn border px-5 py-2.5 text-sm font-semibold"
              style={{ borderColor: 'var(--color-border)' }}
            >
              {localize('Continue Shopping', 'مواصلة التسوق')}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-14 text-center space-y-4">
        <div
          className="theme-card rounded-2xl border p-8 space-y-4"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <h1 className="text-xl font-bold">
            {localize('Your cart is empty', 'سلة التسوق فارغة')}
          </h1>
          <Link
            to="/"
            className="theme-btn inline-block px-5 py-2.5 text-sm font-bold text-white"
            style={{ backgroundColor: 'var(--color-primary)' }}
          >
            {localize('Return to Storefront', 'العودة إلى المتجر')}
          </Link>
        </div>
      </main>
    );
  }

  const stepsMeta = [
    { num: 1 as const, labelEn: '1. Branch & Contact', labelAr: '١. الفرع والتواصل' },
    { num: 2 as const, labelEn: '2. Address & Map Pin', labelAr: '٢. العنوان والخريطة' },
    { num: 3 as const, labelEn: '3. Delivery Quote', labelAr: '٣. تسعيرة التوصيل' },
    { num: 4 as const, labelEn: '4. Payment', labelAr: '٤. الدفع والتأكيد' },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <h1 className="text-2xl font-extrabold">
        {localize('Stepped Checkout', 'إتمام الطلب')}
      </h1>

      {/* Stepper Header */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stepsMeta.map((s) => {
          const active = step === s.num;
          const completed = step > s.num;
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => {
                if (s.num <= step) setStep(s.num);
              }}
              className="theme-btn border px-3 py-2.5 text-xs font-bold text-start transition"
              style={{
                borderColor: active || completed ? 'var(--color-primary)' : 'var(--color-border)',
                backgroundColor: active ? 'var(--color-primary)' : 'var(--color-surface)',
                color: active ? '#ffffff' : 'var(--color-text)',
              }}
            >
              {localize(s.labelEn, s.labelAr)}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {/* STEP 1: Branch, Fulfillment Type & Contact */}
          {step === 1 && (
            <section
              className="theme-card rounded-2xl border p-5 sm:p-6 space-y-5"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <h2 className="text-lg font-bold">
                {localize('Branch & Fulfillment Method', 'فرع التجهيز وطريقة الاستلام')}
              </h2>

              <label className="block space-y-1.5 text-xs">
                <span className="font-bold">
                  {localize('Select Branch', 'اختر الفرع')}
                </span>
                <select
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setSelectedBranchId(e.target.value);
                  }}
                  className="w-full rounded-lg border px-3 py-2.5 text-sm"
                  style={{
                    backgroundColor: 'var(--color-bg)',
                    borderColor: 'var(--color-border)',
                  }}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {localize(b.nameEn, b.nameAr)} — {b.governorate} ({b.code})
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  data-testid="fulfillment-delivery"
                  onClick={() => setFulfillmentType('delivery')}
                  className="theme-btn flex items-start gap-3 border p-4 text-start"
                  style={{
                    borderColor:
                      fulfillmentType === 'delivery'
                        ? 'var(--color-primary)'
                        : 'var(--color-border)',
                    backgroundColor:
                      fulfillmentType === 'delivery'
                        ? 'var(--color-bg)'
                        : 'var(--color-surface)',
                  }}
                >
                  <Truck className="h-5 w-5 mt-0.5 shrink-0" style={{ color: 'var(--color-primary)' }} />
                  <div>
                    <div className="text-sm font-bold">{localize('Home Delivery', 'توصيل للعنوان')}</div>
                    <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                      {localize('Calculated by delivery zone, distance & weight', 'يُحسب حسب المنطقة والمسافة والوزن')}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="fulfillment-pickup"
                  onClick={() => setFulfillmentType('branch_pickup')}
                  className="theme-btn flex items-start gap-3 border p-4 text-start"
                  style={{
                    borderColor:
                      fulfillmentType === 'branch_pickup'
                        ? 'var(--color-primary)'
                        : 'var(--color-border)',
                    backgroundColor:
                      fulfillmentType === 'branch_pickup'
                        ? 'var(--color-bg)'
                        : 'var(--color-surface)',
                  }}
                >
                  <Store className="h-5 w-5 mt-0.5 shrink-0" style={{ color: 'var(--color-primary)' }} />
                  <div>
                    <div className="text-sm font-bold">
                      {localize('Branch Pickup (Free)', 'استلام من الفرع (مجاني)')}
                    </div>
                    <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                      {localize('Zero delivery fee & instant pickup readiness', 'بدون رسوم توصيل وتجهيز مباشر')}
                    </div>
                  </div>
                </button>
              </div>

              {/* Contact Details */}
              <div className="space-y-3 pt-2">
                <div className="text-sm font-bold">
                  {user
                    ? localize('Recipient Contact', 'بيانات التواصل')
                    : localize('Guest Contact Details', 'بيانات التواصل للزائر')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold">{localize('Full Name *', 'الاسم الكامل *')}</span>
                    <input
                      type="text"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder={localize('Your full name', 'الاسم الكامل')}
                      className="w-full rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--color-bg)',
                        borderColor: 'var(--color-border)',
                      }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">{localize('Phone Number *', 'رقم الهاتف *')}</span>
                    <input
                      type="tel"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="+967770000000"
                      className="w-full rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--color-bg)',
                        borderColor: 'var(--color-border)',
                      }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold">{localize('Email (optional)', 'البريد الإلكتروني (اختياري)')}</span>
                    <input
                      type="email"
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--color-bg)',
                        borderColor: 'var(--color-border)',
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="checkout-step1-next"
                  onClick={() => void handleGoToStep(fulfillmentType === 'branch_pickup' ? 3 : 2)}
                  className="theme-btn px-6 py-2.5 text-sm font-bold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {fulfillmentType === 'branch_pickup'
                    ? localize('Continue to Quote', 'متابعة للتسعير')
                    : localize('Continue to Address', 'متابعة للعنوان')}
                </button>
              </div>
            </section>
          )}

          {/* STEP 2: Address & Optional Map Pin */}
          {step === 2 && (
            <section
              className="theme-card rounded-2xl border p-5 sm:p-6 space-y-5"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <h2 className="text-lg font-bold">
                {localize('Delivery Address & Map Pin', 'عنوان التوصيل وتحديد الموقع')}
              </h2>

              {savedAddresses.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold" style={{ color: 'var(--color-muted)' }}>
                    {localize('Saved Addresses', 'عناوينك المحفوظة')}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {savedAddresses.map((sa) => (
                      <button
                        key={sa.id}
                        type="button"
                        onClick={() =>
                          setAddress({
                            governorate: sa.governorate,
                            district: sa.district,
                            area: sa.area,
                            street: sa.street,
                            building: sa.building ?? '',
                            notes: sa.notes ?? '',
                            latitude: sa.latitude,
                            longitude: sa.longitude,
                            pinSource: sa.pinSource,
                          })
                        }
                        className="theme-btn border px-3 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                      >
                        <MapPin className="inline h-3 w-3 me-1" />
                        {sa.label} ({sa.area})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold">{localize('Governorate *', 'المحافظة *')}</span>
                  <input
                    type="text"
                    value={address.governorate}
                    onChange={(e) => setAddress((a) => ({ ...a, governorate: e.target.value }))}
                    placeholder="Sanaa / Aden"
                    className="w-full rounded-lg border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--color-bg)',
                      borderColor: 'var(--color-border)',
                    }}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">{localize('District *', 'المديرية *')}</span>
                  <input
                    type="text"
                    value={address.district}
                    onChange={(e) => setAddress((a) => ({ ...a, district: e.target.value }))}
                    placeholder="Al-Sabeen / Crater"
                    className="w-full rounded-lg border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--color-bg)',
                      borderColor: 'var(--color-border)',
                    }}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">{localize('Area / Neighborhood', 'المنطقة / الحي')}</span>
                  <input
                    type="text"
                    value={address.area}
                    onChange={(e) => setAddress((a) => ({ ...a, area: e.target.value }))}
                    placeholder="Hadda"
                    className="w-full rounded-lg border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--color-bg)',
                      borderColor: 'var(--color-border)',
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold">{localize('Street Address *', 'الشارع *')}</span>
                  <input
                    type="text"
                    value={address.street}
                    onChange={(e) => setAddress((a) => ({ ...a, street: e.target.value }))}
                    placeholder={localize('Hadda Main St', 'شارع حدة الرئيسي')}
                    className="w-full rounded-lg border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--color-bg)',
                      borderColor: 'var(--color-border)',
                    }}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">{localize('Building / Apartment', 'المبنى / الشقة')}</span>
                  <input
                    type="text"
                    value={address.building}
                    onChange={(e) => setAddress((a) => ({ ...a, building: e.target.value }))}
                    className="w-full rounded-lg border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--color-bg)',
                      borderColor: 'var(--color-border)',
                    }}
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold">{localize('Delivery Notes', 'ملاحظات إضافية للمندوب')}</span>
                <input
                  type="text"
                  value={address.notes}
                  onChange={(e) => setAddress((a) => ({ ...a, notes: e.target.value }))}
                  className="w-full rounded-lg border px-3 py-2"
                  style={{
                    backgroundColor: 'var(--color-bg)',
                    borderColor: 'var(--color-border)',
                  }}
                />
              </label>

              <MapPinPicker
                latitude={address.latitude}
                longitude={address.longitude}
                pinSource={address.pinSource}
                centerLat={activeBranch?.latitude}
                centerLng={activeBranch?.longitude}
                onChange={(pin) => setAddress((a) => ({ ...a, ...pin }))}
              />

              <label
                className="flex items-center gap-2.5 rounded-xl border p-3 text-xs cursor-pointer"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
              >
                <input
                  type="checkbox"
                  checked={isUrgent}
                  onChange={(e) => setIsUrgent(e.target.checked)}
                />
                <Zap className="h-4 w-4 text-amber-500" />
                <span className="font-bold">
                  {localize('Priority / Urgent Express Delivery', 'توصيل مستعجل (أولوية قصوى)')}
                </span>
              </label>

              <div className="flex justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="theme-btn border px-5 py-2.5 text-sm font-semibold"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  {localize('Back', 'السابق')}
                </button>
                <button
                  type="button"
                  data-testid="checkout-step2-next"
                  disabled={quoting}
                  onClick={() => void handleGoToStep(3)}
                  className="theme-btn px-6 py-2.5 text-sm font-bold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {quoting
                    ? localize('Calculating...', 'جاري التسعير...')
                    : localize('Calculate Delivery & Quote', 'حساب التوصيل والمراجعة')}
                </button>
              </div>
            </section>
          )}

          {/* STEP 3: Server Quote Review */}
          {step === 3 && quote && (
            <section
              className="theme-card rounded-2xl border p-5 sm:p-6 space-y-5"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold">
                  {localize('Server-Verified Quote & Discounts', 'مراجعة التسعيرة المعتمدة')}
                </h2>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <ShieldCheck className="h-4 w-4" />
                  {localize('Server Recalculated', 'محسوبة من الخادم')}
                </span>
              </div>

              {quote.matchedZone && (
                <div
                  className="rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
                >
                  <span>
                    {localize('Delivery Zone:', 'نطاق التوصيل:')}{' '}
                    <strong>{localize(quote.matchedZone.nameEn, quote.matchedZone.nameAr)}</strong>
                  </span>
                  {quote.distanceKm > 0 && (
                    <span style={{ color: 'var(--color-muted)' }}>
                      {quote.distanceKm.toFixed(2)} km
                    </span>
                  )}
                </div>
              )}

              {/* Coupon & Loyalty Recalculation Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold">{localize('Coupon Code', 'كود الكوبون')}</span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      className="flex-1 rounded-lg border px-3 py-2 font-mono uppercase"
                      style={{
                        backgroundColor: 'var(--color-bg)',
                        borderColor: 'var(--color-border)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void fetchServerQuote()}
                      className="theme-btn border px-3 py-2 font-bold"
                      style={{ borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}
                    >
                      {localize('Recalculate', 'تحديث')}
                    </button>
                  </div>
                </label>

                {user && businessProfile?.loyaltyEnabled && (
                  <label className="space-y-1">
                    <span className="font-semibold">
                      {localize('Redeem Loyalty Points', 'استبدال نقاط الولاء')}
                    </span>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={0}
                        value={redeemLoyaltyPoints}
                        onChange={(e) =>
                          setRedeemLoyaltyPoints(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="flex-1 rounded-lg border px-3 py-2"
                        style={{
                          backgroundColor: 'var(--color-bg)',
                          borderColor: 'var(--color-border)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void fetchServerQuote()}
                        className="theme-btn border px-3 py-2 font-bold"
                        style={{ borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}
                      >
                        {localize('Apply', 'تطبيق')}
                      </button>
                    </div>
                  </label>
                )}
              </div>

              <div className="flex justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep(fulfillmentType === 'branch_pickup' ? 1 : 2)}
                  className="theme-btn border px-5 py-2.5 text-sm font-semibold"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  {localize('Back', 'السابق')}
                </button>
                <button
                  type="button"
                  data-testid="checkout-step3-next"
                  onClick={() => setStep(4)}
                  className="theme-btn px-6 py-2.5 text-sm font-bold text-white"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  {localize('Continue to Payment', 'متابعة لاختيار الدفع')}
                </button>
              </div>
            </section>
          )}

          {/* STEP 4: Payment Selector & Place Order */}
          {step === 4 && (
            <section
              className="theme-card rounded-2xl border p-5 sm:p-6 space-y-5"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <h2 className="text-lg font-bold">
                {localize('Select Payment Method', 'اختر وسيلة الدفع')}
              </h2>

              <PaymentSelector
                methods={paymentMethods}
                selectedCode={selectedPaymentCode}
                onSelect={setSelectedPaymentCode}
              />

              <div className="flex justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="theme-btn border px-5 py-2.5 text-sm font-semibold"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  {localize('Back', 'السابق')}
                </button>

                <button
                  type="button"
                  data-testid="place-order-btn"
                  disabled={placing}
                  onClick={() => void handlePlaceOrder()}
                  className="theme-btn inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--color-primary)' }}
                >
                  <PackageCheck className="h-4 w-4" />
                  <span>
                    {placing
                      ? localize('Placing Order...', 'جاري تأكيد الطلب...')
                      : localize('Confirm & Place Order', 'تأكيد وإرسال الطلب')}
                  </span>
                </button>
              </div>
            </section>
          )}
        </div>

        {/* Live Summary Sidebar */}
        <aside
          className="theme-card rounded-2xl border p-5 space-y-4"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <h3 className="text-base font-extrabold">
            {localize('Checkout Summary', 'ملخص الطلب')}
          </h3>

          <div className="space-y-2 text-xs">
            {cart.items.map((item) => (
              <div key={item.id} className="flex justify-between gap-2">
                <span className="truncate">
                  {item.qty}× {localize(item.productNameEn, item.productNameAr)}
                </span>
                <span className="font-semibold shrink-0">
                  {formatPrice(item.lineSubtotalMinor, currency)}
                </span>
              </div>
            ))}
          </div>

          <div
            className="border-t pt-3 space-y-1.5 text-xs"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <div className="flex justify-between">
              <span style={{ color: 'var(--color-muted)' }}>{localize('Subtotal', 'المجموع الفرعي')}</span>
              <span className="font-semibold">
                {formatPrice(quote?.subtotalMinor ?? cart.subtotalMinor, currency)}
              </span>
            </div>

            {quote && quote.discountMinor > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{localize('Promotions & Coupons', 'العروض والكوبونات')}</span>
                <span>-{formatPrice(quote.discountMinor, currency)}</span>
              </div>
            )}

            {quote && quote.loyaltyDiscountMinor > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{localize('Loyalty Discount', 'خصم نقاط الولاء')}</span>
                <span>-{formatPrice(quote.loyaltyDiscountMinor, currency)}</span>
              </div>
            )}

            <div className="flex justify-between">
              <span style={{ color: 'var(--color-muted)' }}>{localize('Tax', 'الضريبة')}</span>
              <span className="font-semibold">
                {quote ? formatPrice(quote.taxMinor, currency) : '—'}
              </span>
            </div>

            <div className="flex justify-between">
              <span style={{ color: 'var(--color-muted)' }}>
                {localize('Delivery Fee', 'رسوم التوصيل')}
              </span>
              <span data-testid="summary-delivery-fee" className="font-semibold">
                {quote
                  ? quote.deliveryFeeMinor === 0
                    ? localize('Free', 'مجاني')
                    : formatPrice(quote.deliveryFeeMinor, currency)
                  : '—'}
              </span>
            </div>

            <div
              className="flex justify-between border-t pt-2.5 text-base font-extrabold"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <span>{localize('Total', 'الإجمالي النهائي')}</span>
              <span data-testid="summary-total" style={{ color: 'var(--color-primary)' }}>
                {formatPrice(quote?.totalMinor ?? cart.subtotalMinor, currency)}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
