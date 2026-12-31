import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  DB_DIALECT: z.enum(['sqlite', 'postgres']).default('sqlite'),
  SQLITE_PATH: z.string().default('./storage/dev.sqlite'),
  DATABASE_URL: z.string().default('postgres://postgres:postgres@localhost:5432/ecommerce'),

  SESSION_SECRET: z.string().min(16).default('dev-session-secret-change-me-in-production-32chars'),
  APP_ENCRYPTION_KEY: z
    .string()
    .min(32)
    .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  PREVIEW_SIGNING_SECRET: z
    .string()
    .min(16)
    .default('dev-preview-signing-secret-change-me-in-prod'),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_ROOT: z.string().default('./storage/uploads'),

  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  IMPERSONATION_MAX_MINUTES: z.coerce.number().int().min(5).max(120).default(30),

  SEED_DEV_MFA: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  DEV_MFA_SEED_SECRET: z.string().default('JBSWY3DPEHPK3PXP'),
  ENFORCE_MFA: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  MAPS_PROVIDER: z.string().default('builtin'),
  WHATSAPP_API_URL: z.string().optional().default(''),
  WHATSAPP_API_TOKEN: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  corsOrigins: string[];
  dbDialect: 'sqlite' | 'postgres';
  sqlitePath: string;
  databaseUrl: string;
  sessionSecret: string;
  encryptionKeyBytes: Buffer;
  previewSigningSecret: string;
  storageDriver: 'local' | 's3';
  storageRoot: string;
  sessionTtlHours: number;
  loginMaxAttempts: number;
  loginLockoutMinutes: number;
  impersonationMaxMinutes: number;
  seedDevMfa: boolean;
  devMfaSeedSecret: string;
  enforceMfa: boolean;
  mapsProvider: string;
  whatsappApiUrl: string;
  whatsappApiToken: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
}

function deriveAes256Key(raw: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  try {
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length === 32) return b64;
  } catch {
    // fallback to sha256 derivation
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function loadConfig(overrides: Partial<Record<string, string>> = {}): AppConfig {
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.parse(merged);

  if (parsed.NODE_ENV === 'production') {
    if (parsed.SESSION_SECRET.includes('change-me')) {
      throw new Error('Production SESSION_SECRET must not use the default value');
    }
    if (parsed.APP_ENCRYPTION_KEY.startsWith('0123456789abcdef')) {
      throw new Error('Production APP_ENCRYPTION_KEY must not use the default value');
    }
  }

  const sqlitePath =
    parsed.SQLITE_PATH === ':memory:'
      ? ':memory:'
      : path.resolve(process.cwd(), parsed.SQLITE_PATH);
  const storageRoot = path.resolve(process.cwd(), parsed.STORAGE_ROOT);

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    corsOrigins: parsed.CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    dbDialect: parsed.DB_DIALECT,
    sqlitePath,
    databaseUrl: parsed.DATABASE_URL,
    sessionSecret: parsed.SESSION_SECRET,
    encryptionKeyBytes: deriveAes256Key(parsed.APP_ENCRYPTION_KEY),
    previewSigningSecret: parsed.PREVIEW_SIGNING_SECRET,
    storageDriver: parsed.STORAGE_DRIVER,
    storageRoot,
    sessionTtlHours: parsed.SESSION_TTL_HOURS,
    loginMaxAttempts: parsed.LOGIN_MAX_ATTEMPTS,
    loginLockoutMinutes: parsed.LOGIN_LOCKOUT_MINUTES,
    impersonationMaxMinutes: parsed.IMPERSONATION_MAX_MINUTES,
    seedDevMfa: parsed.SEED_DEV_MFA,
    devMfaSeedSecret: parsed.DEV_MFA_SEED_SECRET,
    enforceMfa: parsed.ENFORCE_MFA,
    mapsProvider: parsed.MAPS_PROVIDER,
    whatsappApiUrl: parsed.WHATSAPP_API_URL,
    whatsappApiToken: parsed.WHATSAPP_API_TOKEN,
    smtpHost: parsed.SMTP_HOST,
    smtpPort: parsed.SMTP_PORT,
    smtpUser: parsed.SMTP_USER,
    smtpPass: parsed.SMTP_PASS,
  };
}
