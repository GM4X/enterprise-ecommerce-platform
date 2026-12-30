export type FulfillmentType = 'delivery' | 'branch_pickup';
export type PinSource = 'gps' | 'manual' | 'none';

export interface CartItemDTO {
  id: string;
  variantId: string;
  productId: string;
  productSlug: string;
  sku: string;
  barcode: string | null;
  productNameEn: string;
  productNameAr: string;
  variantTitleEn: string;
  variantTitleAr: string;
  qty: number;
  basePriceMinor: number;
  effectiveUnitPriceMinor: number;
  flashSaleId: string | null;
  lineSubtotalMinor: number;
  weightGrams: number;
  taxable: boolean;
  availableStockQty: number;
  inStock: boolean;
}

export interface CartDTO {
  id: string;
  userId: string | null;
  guestToken: string | null;
  branchId: string | null;
  currency: string;
  couponCode: string | null;
  couponInfo: {
    code: string;
    type: 'percent' | 'fixed' | 'free_shipping';
    value: number;
    valid: boolean;
    invalidReason: string | null;
  } | null;
  items: CartItemDTO[];
  itemCount: number;
  subtotalMinor: number;
  totalWeightGrams: number;
  updatedAt: string;
}

export interface ShippingAddressForm {
  governorate: string;
  district: string;
  area: string;
  street: string;
  building: string;
  notes: string;
  latitude: number | null;
  longitude: number | null;
  pinSource: PinSource;
}

export interface PricingQuoteDTO {
  branchId: string;
  currency: string;
  fulfillmentType: FulfillmentType;
  isUrgent: boolean;
  items: Array<{
    productId: string;
    variantId: string;
    sku: string;
    titleEn: string;
    titleAr: string;
    productNameEn: string;
    productNameAr: string;
    qty: number;
    baseUnitPriceMinor: number;
    effectiveUnitPriceMinor: number;
    lineSubtotalMinor: number;
    lineDiscountMinor: number;
    lineTotalMinor: number;
  }>;
  totalWeightGrams: number;
  subtotalMinor: number;
  promoDiscountMinor: number;
  couponDiscountMinor: number;
  discountMinor: number;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountMinor: number;
  taxRateBps: number;
  taxMinor: number;
  baseDeliveryFeeMinor: number;
  urgentSurchargeMinor: number;
  deliveryFeeMinor: number;
  freeShippingApplied: boolean;
  totalMinor: number;
  appliedCouponCode: string | null;
  matchedZone: {
    id: string;
    nameEn: string;
    nameAr: string;
  } | null;
  distanceKm: number;
}

export interface PaymentMethodDTO {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  mode: 'cod' | 'manual_transfer' | 'external_api';
  providerAdapter: string;
  accountNumber: string | null;
  accountHolderName: string | null;
  qrImageFileId: string | null;
  instructionsEn: string | null;
  instructionsAr: string | null;
  config: Record<string, unknown>;
  isActive: boolean;
  sortOrder: number;
}

export interface PaymentTransactionDTO {
  id: string;
  orderId: string;
  paymentMethodId: string;
  providerCode: string;
  txType: 'charge' | 'cod_collection' | 'refund';
  status: string;
  amountMinor: number;
  currency: string;
  transactionReference: string | null;
  payerAccount: string | null;
  payerName: string | null;
  rejectionReason: string | null;
  expiresAt: string | null;
}

export interface PaymentInstructionsDTO {
  mode: 'cod' | 'manual_transfer' | 'external_api';
  providerCode: string;
  accountNumber: string | null;
  accountHolderName: string | null;
  qrImageFileId: string | null;
  qrPayload: string | null;
  instructionsEn: string | null;
  instructionsAr: string | null;
  requiresReceiptUpload: boolean;
  expiresAt: string | null;
}

export interface PlaceOrderResponseDTO {
  order: {
    id: string;
    orderNumber: string;
    trackingToken: string;
    branchId: string;
    fulfillmentType: FulfillmentType;
    orderStatus: string;
    paymentStatus: string;
    deliveryStatus: string;
    currency: string;
    subtotalMinor: number;
    discountMinor: number;
    deliveryFeeMinor: number;
    taxMinor: number;
    loyaltyDiscountMinor: number;
    totalMinor: number;
    placedAt: string;
  };
  items: Array<{
    id: string;
    sku: string;
    titleEn: string;
    titleAr: string;
    qty: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }>;
  paymentTransaction: PaymentTransactionDTO;
  paymentInstructions: PaymentInstructionsDTO;
  idempotentReplay: boolean;
}
