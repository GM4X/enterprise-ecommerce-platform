export type Locale = 'ar' | 'en';

export type UserStatus = 'active' | 'suspended' | 'locked';

export type MfaState = 'pending_verify' | 'pending_setup' | 'verified';

export type SystemRoleSlug =
  | 'super_admin'
  | 'store_owner'
  | 'branch_manager'
  | 'finance_verifier'
  | 'catalog_manager'
  | 'support_agent'
  | 'courier'
  | 'customer'
  | 'guest';

export const SENSITIVE_MFA_ROLES: readonly SystemRoleSlug[] = [
  'super_admin',
  'store_owner',
  'finance_verifier',
] as const;

export type FileCategory = 'receipt' | 'pod' | 'product' | 'banner' | 'logo' | 'qr';

export type FulfillmentType = 'delivery' | 'branch_pickup';

export type PinSource = 'gps' | 'manual' | 'none';

export type OrderStatus =
  | 'pending_confirmation'
  | 'confirmed'
  | 'preparing'
  | 'ready_for_dispatch'
  | 'out_for_delivery'
  | 'delivered'
  | 'delivery_failed'
  | 'completed'
  | 'cancelled'
  | 'returned';

export type PaymentStatus =
  | 'cod_pending'
  | 'cod_collected'
  | 'awaiting_transfer'
  | 'under_verification'
  | 'pending_gateway'
  | 'authorized'
  | 'paid'
  | 'declined'
  | 'expired'
  | 'cancelled'
  | 'partially_refunded'
  | 'refunded';

export type DeliveryAssignmentStatus =
  | 'unassigned'
  | 'assigned'
  | 'accepted'
  | 'rejected'
  | 'timed_out'
  | 'picked_up'
  | 'in_transit'
  | 'arrived'
  | 'delivered'
  | 'failed';

export type ReturnStatus =
  | 'requested'
  | 'approved'
  | 'rejected'
  | 'item_received'
  | 'refund_pending'
  | 'refunded';

export type PaymentMode = 'cod' | 'manual_transfer' | 'external_api';

export type NotificationChannel = 'in_app' | 'web_push' | 'email' | 'sms' | 'whatsapp';

export interface AuthUserDTO {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  preferredLocale: Locale;
  status: UserStatus;
  mfaEnabled: boolean;
  mfaState: MfaState;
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
  pinSource: PinSource;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
