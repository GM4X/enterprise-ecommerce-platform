import { z } from 'zod';

export const localeSchema = z.enum(['ar', 'en']);

export const registerSchema = z
  .object({
    email: z.string().trim().email().max(255).optional(),
    phone: z
      .string()
      .trim()
      .min(6)
      .max(32)
      .regex(/^[+0-9()\-\s]+$/, 'Invalid phone number format')
      .optional(),
    fullName: z.string().trim().min(2).max(120),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128),
    preferredLocale: localeSchema.optional().default('en'),
  })
  .refine((v) => Boolean(v.email || v.phone), {
    message: 'Either email or phone is required',
    path: ['email'],
  });

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(255),
  password: z.string().min(1).max(128),
  deviceLabel: z.string().trim().max(120).optional(),
});

export const mfaCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
});

export const mfaRecoverSchema = z.object({
  recoveryCode: z.string().trim().min(6).max(64),
});

export const customerAddressCreateSchema = z.object({
  label: z.string().trim().min(1).max(80),
  governorate: z.string().trim().min(1).max(100),
  district: z.string().trim().min(1).max(100),
  area: z.string().trim().min(1).max(120),
  street: z.string().trim().min(1).max(200),
  building: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  pinSource: z.enum(['gps', 'manual', 'none']).optional().default('none'),
  isDefault: z.boolean().optional().default(false),
});

export const customerAddressUpdateSchema = customerAddressCreateSchema.partial();
