export interface ThemePalette {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
}

export interface ThemeTokens {
  colors: ThemePalette;
  darkColors?: ThemePalette;
  fonts: {
    heading: string;
    body: string;
    arabicBody: string;
  };
  buttonStyle: 'rounded' | 'pill' | 'sharp';
  cardStyle: 'elevated' | 'bordered' | 'flat';
  headerLayout: 'classic' | 'centered' | 'compact';
  footerLayout: 'multi_column' | 'minimal' | 'centered';
  productLayout: 'gallery_left' | 'gallery_top' | 'compact';
  checkoutLayout: 'stepped' | 'two_column';
  sectionOrder: string[];
}

export interface BusinessProfileDTO {
  id: string;
  nameEn: string;
  nameAr: string;
  taglineEn: string | null;
  taglineAr: string | null;
  logoFileId: string | null;
  faviconFileId: string | null;
  defaultCurrency: string;
  taxRateBps: number;
  supportEmail: string | null;
  supportPhone: string | null;
  whatsappNumber: string | null;
  addressEn: string | null;
  addressAr: string | null;
  workingHours: Record<string, string>;
  policies: Record<string, string>;
  loyaltyEnabled: boolean;
  loyaltyEarnRateBps: number;
  loyaltyRedeemMinorPerPoint: number;
  setupCompleted: boolean;
  updatedAt: string;
}

export interface BranchDTO {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  governorate: string;
  district: string;
  addressEn: string;
  addressAr: string;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  workingHours: Record<string, string>;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  isActive: boolean;
}

export interface CategoryDTO {
  id: string;
  parentId: string | null;
  slug: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  imageFileId: string | null;
  sortOrder: number;
  isActive: boolean;
  children?: CategoryDTO[];
}

export interface VariantBranchStockDTO {
  branchId: string;
  branchCode: string;
  branchNameEn: string;
  branchNameAr: string;
  stockQty: number;
  reservedQty: number;
  lowStockThreshold: number;
}

export interface ProductVariantDTO {
  id: string;
  productId: string;
  sku: string;
  barcode: string | null;
  titleEn: string;
  titleAr: string;
  attributes: Record<string, string>;
  priceMinor: number;
  compareAtPriceMinor: number | null;
  costMinor: number | null;
  weightGrams: number;
  imageFileId: string | null;
  isActive: boolean;
  branchStock: VariantBranchStockDTO[];
}

export interface ProductDTO {
  id: string;
  categoryId: string;
  categorySlug: string;
  categoryNameEn: string;
  categoryNameAr: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  brand: string | null;
  baseSku: string;
  status: 'draft' | 'active' | 'archived';
  isFeatured: boolean;
  taxable: boolean;
  weightGrams: number;
  minPriceMinor: number;
  maxPriceMinor: number;
  variants: ProductVariantDTO[];
}

export interface BannerDTO {
  id: string;
  titleEn: string;
  titleAr: string;
  subtitleEn: string | null;
  subtitleAr: string | null;
  ctaTextEn: string | null;
  ctaTextAr: string | null;
  ctaUrl: string | null;
  imageFileId: string | null;
  placement: 'hero' | 'mid' | 'promo_strip';
  sortOrder: number;
  isActive: boolean;
}

export interface ActiveThemePayload {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  templateKey: 'modern' | 'classic' | 'minimal' | 'editorial';
  mode: 'light' | 'dark' | 'system';
  tokens: ThemeTokens;
  isPreview: boolean;
  publishedVersionId: string | null;
}

export interface BootstrapResponse {
  businessProfile: BusinessProfileDTO;
  branches: BranchDTO[];
  theme: ActiveThemePayload;
  categories: CategoryDTO[];
  categoryTree: CategoryDTO[];
  banners: BannerDTO[];
}

export interface AuthUserDTO {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  preferredLocale: 'ar' | 'en';
  status: 'active' | 'suspended' | 'locked';
  mfaEnabled: boolean;
  mfaState: 'pending_verify' | 'pending_setup' | 'verified';
  branchId: string | null;
  roles: Array<{
    id: string;
    slug: string;
    nameEn: string;
    nameAr: string;
    branchId: string | null;
    isBranchScoped: boolean;
  }>;
  permissions: string[];
  impersonation?: {
    impersonationId: string;
    impersonatorUserId: string;
    impersonatorName: string;
    reason: string;
    expiresAt: string;
  } | null;
}

export interface CustomerAddressDTO {
  id: string;
  userId: string;
  label: string;
  governorate: string;
  district: string;
  area: string;
  street: string;
  building: string | null;
  notes: string | null;
  latitude: number | null;
  longitude: number | null;
  pinSource: 'gps' | 'manual' | 'none';
  isDefault: boolean;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const GUEST_TOKEN_KEY = 'ecom_guest_token';
const API_BASE = (
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ?? ''
).replace(/\/+$/, '');
let cachedCsrfToken: string | null = null;

export function resolveApiUrl(path: string): string {
  return path.startsWith('http://') || path.startsWith('https://') ? path : `${API_BASE}${path}`;
}

async function compressImageForUpload(
  file: File,
  category: 'logo' | 'product' | 'banner' | 'qr'
): Promise<File> {
  if (
    typeof document === 'undefined' ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
  ) {
    return file;
  }

  const maxDim = category === 'logo' || category === 'qr' ? 1024 : 1600;
  const maxDirectBytes = 1.2 * 1024 * 1024;

  try {
    const objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image'));
      el.src = objectUrl;
    });
    URL.revokeObjectURL(objectUrl);

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (file.size <= maxDirectBytes && width <= maxDim && height <= maxDim) {
      return file;
    }

    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const toBlobAsync = (mime: string, quality?: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

    // Preserve PNG transparency for small logos/icons when compact enough; otherwise use WebP/JPEG
    let outMime = file.type === 'image/png' && category === 'logo' ? 'image/png' : 'image/webp';
    let blob = await toBlobAsync(outMime, outMime === 'image/png' ? undefined : 0.85);
    if (!blob || blob.size > 2 * 1024 * 1024) {
      outMime = 'image/webp';
      blob = await toBlobAsync(outMime, 0.78);
    }
    if (!blob || blob.size > 2.5 * 1024 * 1024) {
      outMime = 'image/jpeg';
      blob = await toBlobAsync(outMime, 0.72);
    }
    if (!blob) return file;

    const ext = outMime === 'image/png' ? 'png' : outMime === 'image/webp' ? 'webp' : 'jpg';
    const baseName = file.name.replace(/\.[^.]+$/, '') || category;
    return new File([blob], `${baseName}.${ext}`, { type: outMime });
  } catch {
    return file;
  }
}

export async function uploadMediaFile(
  file: File,
  category: 'logo' | 'product' | 'banner' | 'qr'
): Promise<{ fileId: string; url: string; mimeType: string; sizeBytes: number }> {
  const optimized = await compressImageForUpload(file, category);
  const formData = new FormData();
  formData.append('file', optimized);
  return apiFetch<{ fileId: string; url: string; mimeType: string; sizeBytes: number }>(
    `/api/v1/files/upload?category=${encodeURIComponent(category)}`,
    {
      method: 'POST',
      body: formData,
    }
  );
}

export function setCsrfTokenCache(token: string | null): void {
  cachedCsrfToken = token;
}

export function getOrCreateGuestToken(): string {
  if (typeof window === 'undefined') return '';
  let existing = window.localStorage.getItem(GUEST_TOKEN_KEY);
  if (!existing) {
    existing =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `guest-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(GUEST_TOKEN_KEY, existing);
  }
  return existing;
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  trackingToken?: string;
  orderNumber?: string;
  skipCsrf?: boolean;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

async function refreshCsrfToken(): Promise<string | null> {
  try {
    const res = await fetch(resolveApiUrl('/api/v1/auth/csrf'), {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { csrfToken?: string | null };
    cachedCsrfToken = json.csrfToken ?? null;
    return cachedCsrfToken;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isMutating = MUTATING_METHODS.has(method);

  if (isMutating && !options.skipCsrf && !cachedCsrfToken) {
    await refreshCsrfToken();
  }

  const exec = async (): Promise<Response> => {
    const headers = new Headers(options.headers);
    const guestToken = getOrCreateGuestToken();
    if (guestToken && !headers.has('X-Guest-Token')) {
      headers.set('X-Guest-Token', guestToken);
    }
    if (options.trackingToken) {
      headers.set('X-Tracking-Token', options.trackingToken);
    }
    if (options.orderNumber) {
      headers.set('X-Order-Number', options.orderNumber);
    }
    if (isMutating && cachedCsrfToken && !options.skipCsrf) {
      headers.set('X-CSRF-Token', cachedCsrfToken);
    }

    let bodyPayload: BodyInit | undefined;
    if (options.body !== undefined) {
      if (options.body instanceof FormData || typeof options.body === 'string') {
        bodyPayload = options.body;
      } else {
        if (!headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        bodyPayload = JSON.stringify(options.body);
      }
    }

    return fetch(resolveApiUrl(path), {
      ...options,
      method,
      headers,
      body: bodyPayload,
      credentials: 'include',
    });
  };

  let res = await exec();

  // Auto-refresh CSRF once and retry on CSRF_INVALID
  if (res.status === 403 && isMutating && !options.skipCsrf) {
    const clone = res.clone();
    const errJson = (await clone.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    if (errJson?.error?.code === 'CSRF_INVALID') {
      await refreshCsrfToken();
      res = await exec();
    }
  }

  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string; details?: unknown };
    } | null;
    throw new ApiClientError(
      res.status,
      errJson?.error?.code ?? 'HTTP_ERROR',
      errJson?.error?.message ?? `Request failed with status ${res.status}`,
      errJson?.error?.details
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  getBootstrap: (params?: { previewThemeId?: string; previewToken?: string }) => {
    const sp = new URLSearchParams();
    if (params?.previewThemeId) sp.set('previewThemeId', params.previewThemeId);
    if (params?.previewToken) sp.set('previewToken', params.previewToken);
    const qs = sp.toString();
    return apiFetch<BootstrapResponse>(`/api/v1/bootstrap${qs ? `?${qs}` : ''}`);
  },
  getProducts: (params: {
    categoryId?: string;
    categorySlug?: string;
    branchId?: string;
    q?: string;
    minPriceMinor?: number;
    maxPriceMinor?: number;
    featured?: boolean;
    sort?: string;
    page?: number;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.categoryId) sp.set('categoryId', params.categoryId);
    if (params.categorySlug) sp.set('categorySlug', params.categorySlug);
    if (params.branchId) sp.set('branchId', params.branchId);
    if (params.q) sp.set('q', params.q);
    if (params.minPriceMinor !== undefined) sp.set('minPriceMinor', String(params.minPriceMinor));
    if (params.maxPriceMinor !== undefined) sp.set('maxPriceMinor', String(params.maxPriceMinor));
    if (params.featured !== undefined) sp.set('featured', String(params.featured));
    if (params.sort) sp.set('sort', params.sort);
    if (params.page) sp.set('page', String(params.page));
    if (params.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return apiFetch<{
      items: ProductDTO[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/api/v1/products${qs ? `?${qs}` : ''}`);
  },
  getProductBySlug: (slug: string, branchId?: string) => {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return apiFetch<{ product: ProductDTO }>(`/api/v1/products/${encodeURIComponent(slug)}${qs}`);
  },
  addToCart: (variantId: string, qty: number, branchId?: string) =>
    apiFetch<{ ok?: boolean }>('/api/v1/cart/items', {
      method: 'POST',
      body: { variantId, qty, branchId },
    }),
};
