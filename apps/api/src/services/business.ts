import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog, type AuditEntryInput } from '../security/audit.js';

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
  createdAt: string;
  updatedAt: string;
}

export interface AuditActorMeta {
  actorUserId: string;
  effectiveUserId?: string;
  impersonationId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export const businessProfileUpdateSchema = z.object({
  nameEn: z.string().trim().min(1).max(160).optional(),
  nameAr: z.string().trim().min(1).max(160).optional(),
  taglineEn: z.string().trim().max(300).nullable().optional(),
  taglineAr: z.string().trim().max(300).nullable().optional(),
  logoFileId: z.string().trim().nullable().optional(),
  faviconFileId: z.string().trim().nullable().optional(),
  defaultCurrency: z.string().trim().min(3).max(8).optional(),
  taxRateBps: z.number().int().min(0).max(5000).optional(),
  supportEmail: z.string().trim().email().max(255).nullable().optional(),
  supportPhone: z.string().trim().max(32).nullable().optional(),
  whatsappNumber: z.string().trim().max(32).nullable().optional(),
  addressEn: z.string().trim().max(400).nullable().optional(),
  addressAr: z.string().trim().max(400).nullable().optional(),
  workingHours: z.record(z.string(), z.string()).optional(),
  policies: z.record(z.string(), z.string()).optional(),
  loyaltyEnabled: z.boolean().optional(),
  loyaltyEarnRateBps: z.number().int().min(0).max(10000).optional(),
  loyaltyRedeemMinorPerPoint: z.number().int().min(0).max(100000).optional(),
  setupCompleted: z.boolean().optional(),
});

export const branchCreateSchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[A-Z0-9_-]+$/i, 'Branch code must be alphanumeric'),
  nameEn: z.string().trim().min(1).max(160),
  nameAr: z.string().trim().min(1).max(160),
  governorate: z.string().trim().min(1).max(100),
  district: z.string().trim().min(1).max(100),
  addressEn: z.string().trim().min(1).max(300),
  addressAr: z.string().trim().min(1).max(300),
  phone: z.string().trim().max(32).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  workingHours: z.record(z.string(), z.string()).optional(),
  pickupEnabled: z.boolean().optional().default(true),
  deliveryEnabled: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

export const branchUpdateSchema = branchCreateSchema.partial();

interface BusinessProfileRow {
  id: string;
  name_en: string;
  name_ar: string;
  tagline_en: string | null;
  tagline_ar: string | null;
  logo_file_id: string | null;
  favicon_file_id: string | null;
  default_currency: string;
  tax_rate_bps: number;
  support_email: string | null;
  support_phone: string | null;
  whatsapp_number: string | null;
  address_en: string | null;
  address_ar: string | null;
  working_hours_json: string;
  policies_json: string;
  loyalty_enabled: number | boolean;
  loyalty_earn_rate_bps: number;
  loyalty_redeem_minor_per_point: number;
  setup_completed: number | boolean;
  updated_at: string;
}

interface BranchRow {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  governorate: string;
  district: string;
  address_en: string;
  address_ar: string;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  working_hours_json: string;
  pickup_enabled: number | boolean;
  delivery_enabled: number | boolean;
  is_active: number | boolean;
  created_at: string;
  updated_at: string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toIsoString(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

function mapBusinessProfile(row: BusinessProfileRow): BusinessProfileDTO {
  return {
    id: row.id,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    taglineEn: row.tagline_en,
    taglineAr: row.tagline_ar,
    logoFileId: row.logo_file_id,
    faviconFileId: row.favicon_file_id,
    defaultCurrency: row.default_currency,
    taxRateBps: Number(row.tax_rate_bps),
    supportEmail: row.support_email,
    supportPhone: row.support_phone,
    whatsappNumber: row.whatsapp_number,
    addressEn: row.address_en,
    addressAr: row.address_ar,
    workingHours: safeParseJson<Record<string, string>>(row.working_hours_json, {}),
    policies: safeParseJson<Record<string, string>>(row.policies_json, {}),
    loyaltyEnabled: Boolean(row.loyalty_enabled),
    loyaltyEarnRateBps: Number(row.loyalty_earn_rate_bps),
    loyaltyRedeemMinorPerPoint: Number(row.loyalty_redeem_minor_per_point),
    setupCompleted: Boolean(row.setup_completed),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapBranch(row: BranchRow): BranchDTO {
  return {
    id: row.id,
    code: row.code,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    governorate: row.governorate,
    district: row.district,
    addressEn: row.address_en,
    addressAr: row.address_ar,
    phone: row.phone,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    workingHours: safeParseJson<Record<string, string>>(row.working_hours_json, {}),
    pickupEnabled: Boolean(row.pickup_enabled),
    deliveryEnabled: Boolean(row.delivery_enabled),
    isActive: Boolean(row.is_active),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export async function getBusinessProfile(db: DbExecutor): Promise<BusinessProfileDTO> {
  const row = await db.get<BusinessProfileRow>('SELECT * FROM business_profile LIMIT 1');
  if (!row) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Business profile not initialized');
  }
  return mapBusinessProfile(row);
}

export async function updateBusinessProfile(
  db: DbClient,
  input: z.infer<typeof businessProfileUpdateSchema>,
  audit: AuditActorMeta
): Promise<BusinessProfileDTO> {
  const data = businessProfileUpdateSchema.parse(input);
  const existing = await db.get<BusinessProfileRow>('SELECT * FROM business_profile LIMIT 1');
  const now = nowIso();

  const updated = await db.transaction(async (tx) => {
    if (!existing) {
      const id = '00000000-0000-4000-8000-000000000001';
      await tx.run(
        `INSERT INTO business_profile (
          id, name_en, name_ar, tagline_en, tagline_ar, logo_file_id, favicon_file_id,
          default_currency, tax_rate_bps, support_email, support_phone, whatsapp_number,
          address_en, address_ar, working_hours_json, policies_json,
          loyalty_enabled, loyalty_earn_rate_bps, loyalty_redeem_minor_per_point,
          setup_completed, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          data.nameEn ?? 'Enterprise Store',
          data.nameAr ?? 'المتجر الإلكتروني',
          data.taglineEn ?? null,
          data.taglineAr ?? null,
          data.logoFileId ?? null,
          data.faviconFileId ?? null,
          data.defaultCurrency ?? 'USD',
          data.taxRateBps ?? 0,
          data.supportEmail ?? null,
          data.supportPhone ?? null,
          data.whatsappNumber ?? null,
          data.addressEn ?? null,
          data.addressAr ?? null,
          JSON.stringify(data.workingHours ?? {}),
          JSON.stringify(data.policies ?? {}),
          data.loyaltyEnabled ?? false,
          data.loyaltyEarnRateBps ?? 100,
          data.loyaltyRedeemMinorPerPoint ?? 10,
          data.setupCompleted ?? true,
          now,
        ]
      );
      const created = await tx.get<BusinessProfileRow>('SELECT * FROM business_profile WHERE id = ?', [id]);
      const dto = mapBusinessProfile(created!);
      await writeAuditLog(tx, {
        actorUserId: audit.actorUserId,
        effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
        impersonationId: audit.impersonationId ?? null,
        action: 'business_profile.create',
        resourceType: 'business_profile',
        resourceId: id,
        ipAddress: audit.ipAddress ?? null,
        userAgent: audit.userAgent ?? null,
        after: dto,
      });
      return dto;
    }

    const beforeDto = mapBusinessProfile(existing);
    await tx.run(
      `UPDATE business_profile SET
        name_en = ?, name_ar = ?, tagline_en = ?, tagline_ar = ?,
        logo_file_id = ?, favicon_file_id = ?,
        default_currency = ?, tax_rate_bps = ?,
        support_email = ?, support_phone = ?, whatsapp_number = ?,
        address_en = ?, address_ar = ?,
        working_hours_json = ?, policies_json = ?,
        loyalty_enabled = ?, loyalty_earn_rate_bps = ?, loyalty_redeem_minor_per_point = ?,
        setup_completed = ?, updated_at = ?
      WHERE id = ?`,
      [
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.taglineEn !== undefined ? data.taglineEn : existing.tagline_en,
        data.taglineAr !== undefined ? data.taglineAr : existing.tagline_ar,
        data.logoFileId !== undefined ? data.logoFileId : existing.logo_file_id,
        data.faviconFileId !== undefined ? data.faviconFileId : existing.favicon_file_id,
        data.defaultCurrency ?? existing.default_currency,
        data.taxRateBps ?? existing.tax_rate_bps,
        data.supportEmail !== undefined ? data.supportEmail : existing.support_email,
        data.supportPhone !== undefined ? data.supportPhone : existing.support_phone,
        data.whatsappNumber !== undefined ? data.whatsappNumber : existing.whatsapp_number,
        data.addressEn !== undefined ? data.addressEn : existing.address_en,
        data.addressAr !== undefined ? data.addressAr : existing.address_ar,
        data.workingHours ? JSON.stringify(data.workingHours) : existing.working_hours_json,
        data.policies ? JSON.stringify(data.policies) : existing.policies_json,
        data.loyaltyEnabled !== undefined ? data.loyaltyEnabled : Boolean(existing.loyalty_enabled),
        data.loyaltyEarnRateBps ?? existing.loyalty_earn_rate_bps,
        data.loyaltyRedeemMinorPerPoint ?? existing.loyalty_redeem_minor_per_point,
        data.setupCompleted !== undefined ? data.setupCompleted : Boolean(existing.setup_completed),
        now,
        existing.id,
      ]
    );

    const row = await tx.get<BusinessProfileRow>('SELECT * FROM business_profile WHERE id = ?', [
      existing.id,
    ]);
    const afterDto = mapBusinessProfile(row!);

    const entry: AuditEntryInput = {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'business_profile.update',
      resourceType: 'business_profile',
      resourceId: existing.id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    };
    await writeAuditLog(tx, entry);
    return afterDto;
  });

  return updated;
}

export async function listBranches(
  db: DbExecutor,
  options: { activeOnly?: boolean } = {}
): Promise<BranchDTO[]> {
  const rows = options.activeOnly
    ? await db.query<BranchRow>(
        'SELECT * FROM branches WHERE is_active = ? ORDER BY created_at ASC',
        [true]
      )
    : await db.query<BranchRow>('SELECT * FROM branches ORDER BY created_at ASC');
  return rows.map(mapBranch);
}

export async function getBranchById(db: DbExecutor, id: string): Promise<BranchDTO> {
  const row = await db.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [id]);
  if (!row) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found');
  }
  return mapBranch(row);
}

export async function createBranch(
  db: DbClient,
  input: z.infer<typeof branchCreateSchema>,
  audit: AuditActorMeta
): Promise<BranchDTO> {
  const data = branchCreateSchema.parse(input);
  const code = data.code.toUpperCase();

  const dup = await db.get<{ id: string }>('SELECT id FROM branches WHERE UPPER(code) = ?', [code]);
  if (dup) {
    throw new AppError(409, ErrorCodes.CONFLICT, `Branch code '${code}' already exists`);
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO branches (
        id, code, name_en, name_ar, governorate, district,
        address_en, address_ar, phone, latitude, longitude,
        working_hours_json, pickup_enabled, delivery_enabled, is_active,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        code,
        data.nameEn,
        data.nameAr,
        data.governorate,
        data.district,
        data.addressEn,
        data.addressAr,
        data.phone ?? null,
        data.latitude ?? null,
        data.longitude ?? null,
        JSON.stringify(data.workingHours ?? {}),
        data.pickupEnabled,
        data.deliveryEnabled,
        data.isActive,
        now,
        now,
      ]
    );
    const created = await tx.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [id]);
    const dto = mapBranch(created!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'branch.create',
      resourceType: 'branch',
      resourceId: id,
      branchId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updateBranch(
  db: DbClient,
  id: string,
  input: z.infer<typeof branchUpdateSchema>,
  audit: AuditActorMeta
): Promise<BranchDTO> {
  const data = branchUpdateSchema.parse(input);
  const existing = await db.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found');
  }

  const nextCode = data.code ? data.code.toUpperCase() : existing.code;
  if (nextCode !== existing.code) {
    const dup = await db.get<{ id: string }>(
      'SELECT id FROM branches WHERE UPPER(code) = ? AND id != ?',
      [nextCode, id]
    );
    if (dup) {
      throw new AppError(409, ErrorCodes.CONFLICT, `Branch code '${nextCode}' already exists`);
    }
  }

  const beforeDto = mapBranch(existing);
  const now = nowIso();

  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE branches SET
        code = ?, name_en = ?, name_ar = ?, governorate = ?, district = ?,
        address_en = ?, address_ar = ?, phone = ?, latitude = ?, longitude = ?,
        working_hours_json = ?, pickup_enabled = ?, delivery_enabled = ?, is_active = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        nextCode,
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.governorate ?? existing.governorate,
        data.district ?? existing.district,
        data.addressEn ?? existing.address_en,
        data.addressAr ?? existing.address_ar,
        data.phone !== undefined ? data.phone : existing.phone,
        data.latitude !== undefined ? data.latitude : existing.latitude,
        data.longitude !== undefined ? data.longitude : existing.longitude,
        data.workingHours ? JSON.stringify(data.workingHours) : existing.working_hours_json,
        data.pickupEnabled !== undefined ? data.pickupEnabled : Boolean(existing.pickup_enabled),
        data.deliveryEnabled !== undefined ? data.deliveryEnabled : Boolean(existing.delivery_enabled),
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        now,
        id,
      ]
    );

    const updated = await tx.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [id]);
    const afterDto = mapBranch(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'branch.update',
      resourceType: 'branch',
      resourceId: id,
      branchId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function deleteBranch(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<BranchRow>('SELECT * FROM branches WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Branch not found');
  }
  const beforeDto = mapBranch(existing);

  await db.transaction(async (tx) => {
    try {
      await tx.run('DELETE FROM branches WHERE id = ?', [id]);
    } catch {
      throw new AppError(
        409,
        ErrorCodes.CONFLICT,
        'Cannot delete branch with existing orders or dependencies; deactivate it instead'
      );
    }
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'branch.delete',
      resourceType: 'branch',
      resourceId: id,
      branchId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}
