import type {
  DeliveryAssignmentStatus,
  OrderStatus,
  PaymentStatus,
  ReturnStatus,
} from './types.js';
import { AppError, ErrorCodes } from './errors.js';

export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_confirmation: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready_for_dispatch', 'cancelled'],
  ready_for_dispatch: ['out_for_delivery', 'delivered', 'cancelled'],
  out_for_delivery: ['delivered', 'delivery_failed'],
  delivery_failed: ['out_for_delivery', 'returned', 'cancelled'],
  delivered: ['completed', 'returned'],
  completed: ['returned'],
  cancelled: [],
  returned: [],
};

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  cod_pending: ['cod_collected', 'cancelled'],
  cod_collected: ['paid', 'cancelled'],
  awaiting_transfer: ['under_verification', 'expired', 'cancelled'],
  under_verification: ['paid', 'declined', 'expired', 'cancelled'],
  pending_gateway: ['authorized', 'paid', 'declined', 'expired', 'cancelled'],
  authorized: ['paid', 'declined', 'expired', 'cancelled'],
  paid: ['partially_refunded', 'refunded'],
  partially_refunded: ['partially_refunded', 'refunded'],
  declined: [],
  expired: [],
  cancelled: [],
  refunded: [],
};

export const DELIVERY_TRANSITIONS: Record<
  DeliveryAssignmentStatus,
  readonly DeliveryAssignmentStatus[]
> = {
  unassigned: ['assigned'],
  assigned: ['accepted', 'rejected', 'timed_out'],
  accepted: ['picked_up', 'failed'],
  rejected: ['assigned'],
  timed_out: ['assigned'],
  picked_up: ['in_transit', 'arrived', 'delivered', 'failed'],
  in_transit: ['arrived', 'delivered', 'failed'],
  arrived: ['delivered', 'failed'],
  delivered: [],
  failed: ['assigned'],
};

export const RETURN_TRANSITIONS: Record<ReturnStatus, readonly ReturnStatus[]> = {
  requested: ['approved', 'rejected'],
  approved: ['item_received', 'refund_pending'],
  rejected: [],
  item_received: ['refund_pending', 'refunded'],
  refund_pending: ['refunded'],
  refunded: [],
};

export function canTransition<T extends string>(
  map: Record<T, readonly T[]>,
  from: T,
  to: T
): boolean {
  const allowed = map[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function assertTransition<T extends string>(
  domain: string,
  map: Record<T, readonly T[]>,
  from: T,
  to: T
): void {
  if (!canTransition(map, from, to)) {
    throw new AppError(
      409,
      ErrorCodes.INVALID_STATE_TRANSITION,
      `Invalid ${domain} transition from '${from}' to '${to}'`,
      { domain, from, to }
    );
  }
}
