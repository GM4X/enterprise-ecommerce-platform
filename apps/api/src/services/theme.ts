import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import type { DbClient, DbExecutor } from '../db/client.js';
import { writeAuditLog } from '../security/audit.js';
import type { AuditActorMeta } from './business.js';

export type ThemeTemplateKey = 'modern' | 'classic' | 'minimal' | 'editorial';
export type ThemeMode = 'light' | 'dark' | 'system';
export type BannerPlacement = 'hero' | 'mid' | 'promo_strip';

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

export interface ThemeVersionDTO {
  id: string;
  themeConfigId: string;
  versionNumber: number;
  templateKey: ThemeTemplateKey;
  mode: ThemeMode;
  snapshot: ThemeTokens;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface ThemeConfigDTO {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  draftTemplateKey: ThemeTemplateKey;
  draftMode: ThemeMode;
  draftTokens: ThemeTokens;
  publishedTemplateKey: ThemeTemplateKey | null;
  publishedMode: ThemeMode | null;
  publishedTokens: ThemeTokens | null;
  isActiveLive: boolean;
  publishedVersionId: string | null;
  updatedBy: string | null;
  updatedAt: string;
  versions?: ThemeVersionDTO[];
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
  placement: BannerPlacement;
  sortOrder: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
}

const paletteSchema = z.object({
  primary: z.string().min(3).max(32),
  secondary: z.string().min(3).max(32),
  accent: z.string().min(3).max(32),
  background: z.string().min(3).max(32),
  surface: z.string().min(3).max(32),
  text: z.string().min(3).max(32),
  muted: z.string().min(3).max(32),
  border: z.string().min(3).max(32),
});

export const themeTokensSchema = z.object({
  colors: paletteSchema,
  darkColors: paletteSchema.optional(),
  fonts: z.object({
    heading: z.string().min(1).max(120),
    body: z.string().min(1).max(120),
    arabicBody: z.string().min(1).max(120),
  }),
  buttonStyle: z.enum(['rounded', 'pill', 'sharp']),
  cardStyle: z.enum(['elevated', 'bordered', 'flat']),
  headerLayout: z.enum(['classic', 'centered', 'compact']),
  footerLayout: z.enum(['multi_column', 'minimal', 'centered']),
  productLayout: z.enum(['gallery_left', 'gallery_top', 'compact']),
  checkoutLayout: z.enum(['stepped', 'two_column']),
  sectionOrder: z.array(z.string().min(1).max(60)).min(1),
});

export const themeCreateSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[a-z0-9_-]+$/i),
  nameEn: z.string().trim().min(1).max(120),
  nameAr: z.string().trim().min(1).max(120),
  draftTemplateKey: z.enum(['modern', 'classic', 'minimal', 'editorial']).default('modern'),
  draftMode: z.enum(['light', 'dark', 'system']).default('light'),
  draftTokens: themeTokensSchema,
});

export const themeUpdateSchema = z.object({
  nameEn: z.string().trim().min(1).max(120).optional(),
  nameAr: z.string().trim().min(1).max(120).optional(),
  draftTemplateKey: z.enum(['modern', 'classic', 'minimal', 'editorial']).optional(),
  draftMode: z.enum(['light', 'dark', 'system']).optional(),
  draftTokens: themeTokensSchema.optional(),
});

export const bannerCreateSchema = z.object({
  titleEn: z.string().trim().min(1).max(200),
  titleAr: z.string().trim().min(1).max(200),
  subtitleEn: z.string().trim().max(400).nullable().optional(),
  subtitleAr: z.string().trim().max(400).nullable().optional(),
  ctaTextEn: z.string().trim().max(80).nullable().optional(),
  ctaTextAr: z.string().trim().max(80).nullable().optional(),
  ctaUrl: z.string().trim().max(300).nullable().optional(),
  imageFileId: z.string().trim().nullable().optional(),
  placement: z.enum(['hero', 'mid', 'promo_strip']).default('hero'),
  sortOrder: z.number().int().default(0),
  startsAt: z.string().trim().nullable().optional(),
  endsAt: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const bannerUpdateSchema = bannerCreateSchema.partial();

export const DEFAULT_THEME_TOKENS: ThemeTokens = {
  colors: {
    primary: '#0f766e',
    secondary: '#1e293b',
    accent: '#d97706',
    background: '#f8fafc',
    surface: '#ffffff',
    text: '#0f172a',
    muted: '#64748b',
    border: '#e2e8f0',
  },
  darkColors: {
    primary: '#2dd4bf',
    secondary: '#94a3b8',
    accent: '#fbbf24',
    background: '#0b1120',
    surface: '#111827',
    text: '#f1f5f9',
    muted: '#94a3b8',
    border: '#1f2937',
  },
  fonts: {
    heading: 'Inter, Cairo, Tahoma, sans-serif',
    body: 'Inter, Cairo, Tahoma, sans-serif',
    arabicBody: 'Cairo, Tahoma, Arial, sans-serif',
  },
  buttonStyle: 'rounded',
  cardStyle: 'elevated',
  headerLayout: 'classic',
  footerLayout: 'multi_column',
  productLayout: 'gallery_left',
  checkoutLayout: 'stepped',
  sectionOrder: ['hero', 'promo_strip', 'categories', 'featured_products', 'mid_banner', 'new_arrivals', 'policies'],
};

interface ThemeConfigRow {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  draft_template_key: ThemeTemplateKey;
  draft_mode: ThemeMode;
  draft_tokens_json: string;
  published_template_key: ThemeTemplateKey | null;
  published_mode: ThemeMode | null;
  published_tokens_json: string | null;
  is_active_live: number | boolean;
  published_version_id: string | null;
  updated_by: string | null;
  updated_at: string;
}

interface ThemeVersionRow {
  id: string;
  theme_config_id: string;
  version_number: number;
  template_key: ThemeTemplateKey;
  mode: ThemeMode;
  snapshot_json: string;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

interface BannerRow {
  id: string;
  title_en: string;
  title_ar: string;
  subtitle_en: string | null;
  subtitle_ar: string | null;
  cta_text_en: string | null;
  cta_text_ar: string | null;
  cta_url: string | null;
  image_file_id: string | null;
  placement: BannerPlacement;
  sort_order: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: number | boolean;
}

function toIso(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

function parseTokens(raw: string | null | undefined, fallback: ThemeTokens | null): ThemeTokens | null {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as ThemeTokens;
  } catch {
    return fallback;
  }
}

function mapThemeVersion(row: ThemeVersionRow): ThemeVersionDTO {
  return {
    id: row.id,
    themeConfigId: row.theme_config_id,
    versionNumber: Number(row.version_number),
    templateKey: row.template_key,
    mode: row.mode,
    snapshot: parseTokens(row.snapshot_json, DEFAULT_THEME_TOKENS)!,
    note: row.note,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
  };
}

function mapThemeConfig(row: ThemeConfigRow, versions?: ThemeVersionDTO[]): ThemeConfigDTO {
  return {
    id: row.id,
    code: row.code,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    draftTemplateKey: row.draft_template_key,
    draftMode: row.draft_mode,
    draftTokens: parseTokens(row.draft_tokens_json, DEFAULT_THEME_TOKENS)!,
    publishedTemplateKey: row.published_template_key,
    publishedMode: row.published_mode,
    publishedTokens: parseTokens(row.published_tokens_json, null),
    isActiveLive: Boolean(row.is_active_live),
    publishedVersionId: row.published_version_id,
    updatedBy: row.updated_by,
    updatedAt: toIso(row.updated_at),
    ...(versions ? { versions } : {}),
  };
}

function mapBanner(row: BannerRow): BannerDTO {
  return {
    id: row.id,
    titleEn: row.title_en,
    titleAr: row.title_ar,
    subtitleEn: row.subtitle_en,
    subtitleAr: row.subtitle_ar,
    ctaTextEn: row.cta_text_en,
    ctaTextAr: row.cta_text_ar,
    ctaUrl: row.cta_url,
    imageFileId: row.image_file_id,
    placement: row.placement,
    sortOrder: Number(row.sort_order),
    startsAt: row.starts_at ? toIso(row.starts_at) : null,
    endsAt: row.ends_at ? toIso(row.ends_at) : null,
    isActive: Boolean(row.is_active),
  };
}

export function signPreviewToken(
  themeId: string,
  secret: string,
  ttlSeconds = 3600
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ themeId, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyPreviewToken(
  token: string,
  expectedThemeId: string,
  secret: string
): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      themeId?: string;
      exp?: number;
    };
    if (decoded.themeId !== expectedThemeId) return false;
    if (typeof decoded.exp !== 'number' || decoded.exp < Math.floor(Date.now() / 1000)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function listThemes(db: DbExecutor): Promise<ThemeConfigDTO[]> {
  const rows = await db.query<ThemeConfigRow>(
    'SELECT * FROM theme_configs ORDER BY is_active_live DESC, updated_at DESC'
  );
  const versions = await db.query<ThemeVersionRow>(
    'SELECT * FROM theme_versions ORDER BY version_number DESC'
  );
  const byTheme = new Map<string, ThemeVersionDTO[]>();
  for (const v of versions) {
    const list = byTheme.get(v.theme_config_id) ?? [];
    list.push(mapThemeVersion(v));
    byTheme.set(v.theme_config_id, list);
  }
  return rows.map((r) => mapThemeConfig(r, byTheme.get(r.id) ?? []));
}

export async function getThemeById(db: DbExecutor, id: string): Promise<ThemeConfigDTO> {
  const row = await db.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
  if (!row) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Theme not found');
  }
  const versions = await db.query<ThemeVersionRow>(
    'SELECT * FROM theme_versions WHERE theme_config_id = ? ORDER BY version_number DESC',
    [id]
  );
  return mapThemeConfig(row, versions.map(mapThemeVersion));
}

export async function getLiveThemeForStorefront(
  db: DbExecutor,
  previewThemeId?: string
): Promise<{
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  templateKey: ThemeTemplateKey;
  mode: ThemeMode;
  tokens: ThemeTokens;
  isPreview: boolean;
  publishedVersionId: string | null;
}> {
  if (previewThemeId) {
    const previewRow = await db.get<ThemeConfigRow>(
      'SELECT * FROM theme_configs WHERE id = ?',
      [previewThemeId]
    );
    if (!previewRow) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Preview theme not found');
    }
    return {
      id: previewRow.id,
      code: previewRow.code,
      nameEn: previewRow.name_en,
      nameAr: previewRow.name_ar,
      templateKey: previewRow.draft_template_key,
      mode: previewRow.draft_mode,
      tokens: parseTokens(previewRow.draft_tokens_json, DEFAULT_THEME_TOKENS)!,
      isPreview: true,
      publishedVersionId: previewRow.published_version_id,
    };
  }

  const live = await db.get<ThemeConfigRow>(
    'SELECT * FROM theme_configs WHERE is_active_live = ? AND published_tokens_json IS NOT NULL LIMIT 1',
    [true]
  );
  if (!live) {
    return {
      id: 'default',
      code: 'modern',
      nameEn: 'Modern Default',
      nameAr: 'التصميم العصري الافتراضي',
      templateKey: 'modern',
      mode: 'light',
      tokens: DEFAULT_THEME_TOKENS,
      isPreview: false,
      publishedVersionId: null,
    };
  }

  return {
    id: live.id,
    code: live.code,
    nameEn: live.name_en,
    nameAr: live.name_ar,
    templateKey: live.published_template_key ?? live.draft_template_key,
    mode: live.published_mode ?? live.draft_mode,
    tokens: parseTokens(live.published_tokens_json, DEFAULT_THEME_TOKENS)!,
    isPreview: false,
    publishedVersionId: live.published_version_id,
  };
}

export async function createTheme(
  db: DbClient,
  input: z.infer<typeof themeCreateSchema>,
  audit: AuditActorMeta
): Promise<ThemeConfigDTO> {
  const data = themeCreateSchema.parse(input);
  const dup = await db.get<{ id: string }>('SELECT id FROM theme_configs WHERE LOWER(code) = ?', [
    data.code.toLowerCase(),
  ]);
  if (dup) {
    throw new AppError(409, ErrorCodes.CONFLICT, `Theme code '${data.code}' already exists`);
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO theme_configs (
        id, code, name_en, name_ar,
        draft_template_key, draft_mode, draft_tokens_json,
        published_template_key, published_mode, published_tokens_json,
        is_active_live, published_version_id, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, NULL, ?, ?)`,
      [
        id,
        data.code.toLowerCase(),
        data.nameEn,
        data.nameAr,
        data.draftTemplateKey,
        data.draftMode,
        JSON.stringify(data.draftTokens),
        false,
        audit.effectiveUserId ?? audit.actorUserId,
        now,
      ]
    );
    const created = await tx.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
    const dto = mapThemeConfig(created!, []);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'theme.create',
      resourceType: 'theme_config',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updateThemeDraft(
  db: DbClient,
  id: string,
  input: z.infer<typeof themeUpdateSchema>,
  audit: AuditActorMeta
): Promise<ThemeConfigDTO> {
  const data = themeUpdateSchema.parse(input);
  const existing = await db.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Theme not found');
  }

  const beforeDto = mapThemeConfig(existing);
  const now = nowIso();

  return db.transaction(async (tx) => {
    // Strictly updates ONLY draft_* fields; published_* and is_active_live remain untouched
    await tx.run(
      `UPDATE theme_configs SET
        name_en = ?, name_ar = ?,
        draft_template_key = ?, draft_mode = ?, draft_tokens_json = ?,
        updated_by = ?, updated_at = ?
      WHERE id = ?`,
      [
        data.nameEn ?? existing.name_en,
        data.nameAr ?? existing.name_ar,
        data.draftTemplateKey ?? existing.draft_template_key,
        data.draftMode ?? existing.draft_mode,
        data.draftTokens ? JSON.stringify(data.draftTokens) : existing.draft_tokens_json,
        audit.effectiveUserId ?? audit.actorUserId,
        now,
        id,
      ]
    );

    const updated = await tx.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
    const versions = await tx.query<ThemeVersionRow>(
      'SELECT * FROM theme_versions WHERE theme_config_id = ? ORDER BY version_number DESC',
      [id]
    );
    const afterDto = mapThemeConfig(updated!, versions.map(mapThemeVersion));

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'theme.update_draft',
      resourceType: 'theme_config',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function publishTheme(
  db: DbClient,
  id: string,
  note: string | undefined,
  audit: AuditActorMeta
): Promise<ThemeConfigDTO> {
  const existing = await db.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Theme not found');
  }

  const now = nowIso();
  const versionId = crypto.randomUUID();
  const beforeDto = mapThemeConfig(existing);

  return db.transaction(async (tx) => {
    const maxRow = await tx.get<{ max_ver: number | null }>(
      'SELECT MAX(version_number) AS max_ver FROM theme_versions WHERE theme_config_id = ?',
      [id]
    );
    const nextVersion = Number(maxRow?.max_ver ?? 0) + 1;

    await tx.run(
      `INSERT INTO theme_versions (
        id, theme_config_id, version_number, template_key, mode, snapshot_json, note, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        versionId,
        id,
        nextVersion,
        existing.draft_template_key,
        existing.draft_mode,
        existing.draft_tokens_json,
        note ?? `Published v${nextVersion}`,
        audit.effectiveUserId ?? audit.actorUserId,
        now,
      ]
    );

    await tx.run('UPDATE theme_configs SET is_active_live = ? WHERE id != ?', [false, id]);
    await tx.run(
      `UPDATE theme_configs SET
        published_template_key = draft_template_key,
        published_mode = draft_mode,
        published_tokens_json = draft_tokens_json,
        is_active_live = ?,
        published_version_id = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?`,
      [true, versionId, audit.effectiveUserId ?? audit.actorUserId, now, id]
    );

    const updated = await tx.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
    const versions = await tx.query<ThemeVersionRow>(
      'SELECT * FROM theme_versions WHERE theme_config_id = ? ORDER BY version_number DESC',
      [id]
    );
    const afterDto = mapThemeConfig(updated!, versions.map(mapThemeVersion));

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'theme.publish',
      resourceType: 'theme_config',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: { publishedVersionId: versionId, versionNumber: nextVersion, note: note ?? null },
    });

    return afterDto;
  });
}

export async function rollbackTheme(
  db: DbClient,
  id: string,
  versionId: string,
  note: string | undefined,
  audit: AuditActorMeta
): Promise<ThemeConfigDTO> {
  const existing = await db.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Theme not found');
  }

  const targetVersion = await db.get<ThemeVersionRow>(
    'SELECT * FROM theme_versions WHERE id = ? AND theme_config_id = ?',
    [versionId, id]
  );
  if (!targetVersion) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Theme version not found for this theme');
  }

  const now = nowIso();
  const beforeDto = mapThemeConfig(existing);

  return db.transaction(async (tx) => {
    const maxRow = await tx.get<{ max_ver: number | null }>(
      'SELECT MAX(version_number) AS max_ver FROM theme_versions WHERE theme_config_id = ?',
      [id]
    );
    const nextVersion = Number(maxRow?.max_ver ?? 0) + 1;
    const rollbackSnapshotId = crypto.randomUUID();

    await tx.run(
      `INSERT INTO theme_versions (
        id, theme_config_id, version_number, template_key, mode, snapshot_json, note, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        rollbackSnapshotId,
        id,
        nextVersion,
        targetVersion.template_key,
        targetVersion.mode,
        targetVersion.snapshot_json,
        note ?? `Rollback to v${targetVersion.version_number}`,
        audit.effectiveUserId ?? audit.actorUserId,
        now,
      ]
    );

    await tx.run('UPDATE theme_configs SET is_active_live = ? WHERE id != ?', [false, id]);
    await tx.run(
      `UPDATE theme_configs SET
        draft_template_key = ?,
        draft_mode = ?,
        draft_tokens_json = ?,
        published_template_key = ?,
        published_mode = ?,
        published_tokens_json = ?,
        is_active_live = ?,
        published_version_id = ?,
        updated_by = ?,
        updated_at = ?
      WHERE id = ?`,
      [
        targetVersion.template_key,
        targetVersion.mode,
        targetVersion.snapshot_json,
        targetVersion.template_key,
        targetVersion.mode,
        targetVersion.snapshot_json,
        true,
        rollbackSnapshotId,
        audit.effectiveUserId ?? audit.actorUserId,
        now,
        id,
      ]
    );

    const updated = await tx.get<ThemeConfigRow>('SELECT * FROM theme_configs WHERE id = ?', [id]);
    const versions = await tx.query<ThemeVersionRow>(
      'SELECT * FROM theme_versions WHERE theme_config_id = ? ORDER BY version_number DESC',
      [id]
    );
    const afterDto = mapThemeConfig(updated!, versions.map(mapThemeVersion));

    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'theme.rollback',
      resourceType: 'theme_config',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: {
        restoredFromVersionId: targetVersion.id,
        restoredFromVersionNumber: targetVersion.version_number,
        newPublishedVersionId: rollbackSnapshotId,
        note: note ?? null,
      },
    });

    return afterDto;
  });
}

export async function listBanners(
  db: DbExecutor,
  options: { activeOnly?: boolean; placement?: BannerPlacement } = {}
): Promise<BannerDTO[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (options.activeOnly) {
    const now = nowIso();
    conditions.push('is_active = ?');
    params.push(true);
    conditions.push('(starts_at IS NULL OR starts_at <= ?)');
    params.push(now);
    conditions.push('(ends_at IS NULL OR ends_at >= ?)');
    params.push(now);
  }
  if (options.placement) {
    conditions.push('placement = ?');
    params.push(options.placement);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await db.query<BannerRow>(
    `SELECT * FROM banners ${where} ORDER BY sort_order ASC, id ASC`,
    params
  );
  return rows.map(mapBanner);
}

export async function createBanner(
  db: DbClient,
  input: z.infer<typeof bannerCreateSchema>,
  audit: AuditActorMeta
): Promise<BannerDTO> {
  const data = bannerCreateSchema.parse(input);
  const id = crypto.randomUUID();

  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO banners (
        id, title_en, title_ar, subtitle_en, subtitle_ar,
        cta_text_en, cta_text_ar, cta_url, image_file_id,
        placement, sort_order, starts_at, ends_at, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.titleEn,
        data.titleAr,
        data.subtitleEn ?? null,
        data.subtitleAr ?? null,
        data.ctaTextEn ?? null,
        data.ctaTextAr ?? null,
        data.ctaUrl ?? null,
        data.imageFileId ?? null,
        data.placement,
        data.sortOrder,
        data.startsAt ?? null,
        data.endsAt ?? null,
        data.isActive,
      ]
    );
    const created = await tx.get<BannerRow>('SELECT * FROM banners WHERE id = ?', [id]);
    const dto = mapBanner(created!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'banner.create',
      resourceType: 'banner',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      after: dto,
    });
    return dto;
  });
}

export async function updateBanner(
  db: DbClient,
  id: string,
  input: z.infer<typeof bannerUpdateSchema>,
  audit: AuditActorMeta
): Promise<BannerDTO> {
  const data = bannerUpdateSchema.parse(input);
  const existing = await db.get<BannerRow>('SELECT * FROM banners WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Banner not found');
  }
  const beforeDto = mapBanner(existing);

  return db.transaction(async (tx) => {
    await tx.run(
      `UPDATE banners SET
        title_en = ?, title_ar = ?, subtitle_en = ?, subtitle_ar = ?,
        cta_text_en = ?, cta_text_ar = ?, cta_url = ?, image_file_id = ?,
        placement = ?, sort_order = ?, starts_at = ?, ends_at = ?, is_active = ?
      WHERE id = ?`,
      [
        data.titleEn ?? existing.title_en,
        data.titleAr ?? existing.title_ar,
        data.subtitleEn !== undefined ? data.subtitleEn : existing.subtitle_en,
        data.subtitleAr !== undefined ? data.subtitleAr : existing.subtitle_ar,
        data.ctaTextEn !== undefined ? data.ctaTextEn : existing.cta_text_en,
        data.ctaTextAr !== undefined ? data.ctaTextAr : existing.cta_text_ar,
        data.ctaUrl !== undefined ? data.ctaUrl : existing.cta_url,
        data.imageFileId !== undefined ? data.imageFileId : existing.image_file_id,
        data.placement ?? existing.placement,
        data.sortOrder ?? existing.sort_order,
        data.startsAt !== undefined ? data.startsAt : existing.starts_at,
        data.endsAt !== undefined ? data.endsAt : existing.ends_at,
        data.isActive !== undefined ? data.isActive : Boolean(existing.is_active),
        id,
      ]
    );
    const updated = await tx.get<BannerRow>('SELECT * FROM banners WHERE id = ?', [id]);
    const afterDto = mapBanner(updated!);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'banner.update',
      resourceType: 'banner',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
      after: afterDto,
    });
    return afterDto;
  });
}

export async function deleteBanner(
  db: DbClient,
  id: string,
  audit: AuditActorMeta
): Promise<void> {
  const existing = await db.get<BannerRow>('SELECT * FROM banners WHERE id = ?', [id]);
  if (!existing) {
    throw new AppError(404, ErrorCodes.NOT_FOUND, 'Banner not found');
  }
  const beforeDto = mapBanner(existing);
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM banners WHERE id = ?', [id]);
    await writeAuditLog(tx, {
      actorUserId: audit.actorUserId,
      effectiveUserId: audit.effectiveUserId ?? audit.actorUserId,
      impersonationId: audit.impersonationId ?? null,
      action: 'banner.delete',
      resourceType: 'banner',
      resourceId: id,
      ipAddress: audit.ipAddress ?? null,
      userAgent: audit.userAgent ?? null,
      before: beforeDto,
    });
  });
}
