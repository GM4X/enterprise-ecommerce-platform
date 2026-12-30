import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCodes, nowIso } from '@ecommerce/shared';
import { hashPassword } from '../security/argon2.js';
import { verifyAuditChain, writeAuditLog } from '../security/audit.js';
import { startImpersonation, stopImpersonation } from '../security/impersonation.js';
import { assertAnyPermission, assertAuthenticated, assertPermission } from '../security/rbac.js';
import {
  SESSION_COOKIE_NAME,
  revokeSession,
  type ResolvedAuthContext,
} from '../security/sessions.js';

function toIso(val: string | Date): string {
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

function toIsoOpt(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  return typeof val === 'string' ? val : new Date(val).toISOString();
}

function actorIds(request: FastifyRequest, auth: ResolvedAuthContext) {
  return {
    actorUserId: auth.user.impersonation?.impersonatorUserId ?? auth.user.id,
    effectiveUserId: auth.user.id,
    impersonationId: auth.user.impersonation?.impersonationId ?? null,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'] ?? null,
  };
}

const roleCreateSchema = z.object({
  slug: z.string().trim().min(2).max(60).regex(/^[a-z0-9_:-]+$/i, 'Invalid role slug'),
  nameEn: z.string().trim().min(1).max(120),
  nameAr: z.string().trim().min(1).max(120),
  description: z.string().trim().max(400).nullable().optional(),
  isBranchScoped: z.boolean().default(false),
  permissionCodes: z.array(z.string().trim().min(1)).optional(),
  permissionIds: z.array(z.string().trim().min(1)).optional(),
});

const roleUpdateSchema = z.object({
  nameEn: z.string().trim().min(1).max(120).optional(),
  nameAr: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  isBranchScoped: z.boolean().optional(),
  permissionCodes: z.array(z.string().trim().min(1)).optional(),
  permissionIds: z.array(z.string().trim().min(1)).optional(),
});

const userCreateSchema = z
  .object({
    email: z.string().trim().email().max(255).nullable().optional(),
    phone: z.string().trim().min(6).max(32).nullable().optional(),
    fullName: z.string().trim().min(2).max(120),
    password: z.string().min(8).max(128),
    preferredLocale: z.enum(['ar', 'en']).default('en'),
    branchId: z.string().trim().nullable().optional(),
    roles: z
      .array(
        z.object({
          role_id: z.string().trim().min(1).optional(),
          roleId: z.string().trim().min(1).optional(),
          branch_id: z.string().trim().nullable().optional(),
          branchId: z.string().trim().nullable().optional(),
        })
      )
      .optional(),
  })
  .refine((v) => Boolean(v.email || v.phone), {
    message: 'Either email or phone is required',
    path: ['email'],
  });

const userUpdateSchema = z.object({
  email: z.string().trim().email().max(255).nullable().optional(),
  phone: z.string().trim().min(6).max(32).nullable().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  preferredLocale: z.enum(['ar', 'en']).optional(),
  branchId: z.string().trim().nullable().optional(),
  status: z.enum(['active', 'suspended', 'locked']).optional(),
  password: z.string().min(8).max(128).optional(),
});

const userRolesAssignSchema = z.object({
  roles: z.array(
    z
      .object({
        role_id: z.string().trim().min(1).optional(),
        roleId: z.string().trim().min(1).optional(),
        branch_id: z.string().trim().nullable().optional(),
        branchId: z.string().trim().nullable().optional(),
      })
      .refine((r) => Boolean(r.role_id || r.roleId), {
        message: 'role_id is required',
      })
  ),
});

const suspendBodySchema = z
  .object({
    suspended: z.boolean().optional().default(true),
    reason: z.string().trim().max(300).optional(),
  })
  .optional()
  .default({ suspended: true });

const impersonateStartSchema = z.object({
  targetUserId: z.string().trim().min(1),
  reason: z.string().trim().min(3).max(300),
  ttlMinutes: z.coerce.number().int().min(5).max(120).optional(),
});

const auditQuerySchema = z.object({
  action: z.string().trim().optional(),
  resourceType: z.string().trim().optional(),
  actorUserId: z.string().trim().optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function superAdminRoutes(app: FastifyInstance): Promise<void> {
  // ---------------- Permissions ----------------
  app.get('/api/v1/super-admin/permissions', async (request, reply) => {
    assertAnyPermission(request.auth, ['permissions:read', 'roles:read', 'rbac:manage']);
    const permissions = await app.db.query<{
      id: string;
      code: string;
      resource: string;
      action: string;
      description: string | null;
    }>('SELECT id, code, resource, action, description FROM permissions ORDER BY resource ASC, action ASC');
    return reply.status(200).send({ permissions });
  });

  // ---------------- Roles CRUD (Permission Builder) ----------------
  app.get('/api/v1/super-admin/roles', async (request, reply) => {
    assertAnyPermission(request.auth, ['roles:read', 'rbac:manage']);
    const roleRows = await app.db.query<{
      id: string;
      slug: string;
      name_en: string;
      name_ar: string;
      description: string | null;
      is_system: number | boolean;
      is_branch_scoped: number | boolean;
      created_at: string;
    }>('SELECT * FROM roles ORDER BY is_system DESC, slug ASC');

    const rpRows = await app.db.query<{
      role_id: string;
      permission_id: string;
      code: string;
    }>(
      `SELECT rp.role_id, rp.permission_id, p.code
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
       ORDER BY p.code ASC`
    );

    const userCountRows = await app.db.query<{ role_id: string; cnt: number }>(
      'SELECT role_id, COUNT(DISTINCT user_id) AS cnt FROM user_roles GROUP BY role_id'
    );
    const countMap = new Map(userCountRows.map((r) => [r.role_id, Number(r.cnt)]));

    const permCodesByRole = new Map<string, string[]>();
    const permIdsByRole = new Map<string, string[]>();
    for (const rp of rpRows) {
      const codes = permCodesByRole.get(rp.role_id) ?? [];
      codes.push(rp.code);
      permCodesByRole.set(rp.role_id, codes);

      const ids = permIdsByRole.get(rp.role_id) ?? [];
      ids.push(rp.permission_id);
      permIdsByRole.set(rp.role_id, ids);
    }

    return reply.status(200).send({
      roles: roleRows.map((r) => ({
        id: r.id,
        slug: r.slug,
        nameEn: r.name_en,
        nameAr: r.name_ar,
        description: r.description,
        isSystem: Boolean(r.is_system),
        isBranchScoped: Boolean(r.is_branch_scoped),
        permissionCodes: permCodesByRole.get(r.id) ?? [],
        permissionIds: permIdsByRole.get(r.id) ?? [],
        userCount: countMap.get(r.id) ?? 0,
        createdAt: toIso(r.created_at),
      })),
    });
  });

  app.post('/api/v1/super-admin/roles', async (request, reply) => {
    const auth = assertAnyPermission(request.auth, ['roles:write', 'rbac:manage']);
    const body = roleCreateSchema.parse(request.body);
    const slug = body.slug.toLowerCase();

    const dup = await app.db.get<{ id: string }>('SELECT id FROM roles WHERE LOWER(slug) = ?', [slug]);
    if (dup) {
      throw new AppError(409, ErrorCodes.CONFLICT, `Role slug '${slug}' already exists`);
    }

    const allPerms = await app.db.query<{ id: string; code: string }>('SELECT id, code FROM permissions');
    const permIdByCode = new Map(allPerms.map((p) => [p.code, p.id]));
    const permCodeById = new Map(allPerms.map((p) => [p.id, p.code]));

    const resolvedPermIds = new Set<string>();
    for (const code of body.permissionCodes ?? []) {
      const id = permIdByCode.get(code);
      if (!id) throw new AppError(400, ErrorCodes.VALIDATION_ERROR, `Unknown permission code: ${code}`);
      resolvedPermIds.add(id);
    }
    for (const id of body.permissionIds ?? []) {
      if (!permCodeById.has(id)) {
        throw new AppError(400, ErrorCodes.VALIDATION_ERROR, `Unknown permission id: ${id}`);
      }
      resolvedPermIds.add(id);
    }

    const roleId = crypto.randomUUID();
    const now = nowIso();
    const meta = actorIds(request, auth);

    await app.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO roles (id, slug, name_en, name_ar, description, is_system, is_branch_scoped, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          roleId,
          slug,
          body.nameEn,
          body.nameAr,
          body.description ?? null,
          false,
          body.isBranchScoped,
          now,
        ]
      );

      for (const permId of resolvedPermIds) {
        await tx.run(
          'INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
          [roleId, permId]
        );
      }

      await writeAuditLog(tx, {
        ...meta,
        action: 'role.create',
        resourceType: 'role',
        resourceId: roleId,
        after: {
          id: roleId,
          slug,
          nameEn: body.nameEn,
          nameAr: body.nameAr,
          isBranchScoped: body.isBranchScoped,
          permissionCodes: Array.from(resolvedPermIds).map((id) => permCodeById.get(id)),
        },
      });
    });

    return reply.status(201).send({
      role: {
        id: roleId,
        slug,
        nameEn: body.nameEn,
        nameAr: body.nameAr,
        description: body.description ?? null,
        isSystem: false,
        isBranchScoped: body.isBranchScoped,
        permissionIds: Array.from(resolvedPermIds),
        permissionCodes: Array.from(resolvedPermIds)
          .map((id) => permCodeById.get(id)!)
          .sort(),
        userCount: 0,
        createdAt: now,
      },
    });
  });

  app.put<{ Params: { id: string } }>('/api/v1/super-admin/roles/:id', async (request, reply) => {
    const auth = assertAnyPermission(request.auth, ['roles:write', 'rbac:manage']);
    const body = roleUpdateSchema.parse(request.body);

    const existing = await app.db.get<{
      id: string;
      slug: string;
      name_en: string;
      name_ar: string;
      description: string | null;
      is_system: number | boolean;
      is_branch_scoped: number | boolean;
      created_at: string;
    }>('SELECT * FROM roles WHERE id = ?', [request.params.id]);

    if (!existing) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Role not found');
    }

    const allPerms = await app.db.query<{ id: string; code: string }>('SELECT id, code FROM permissions');
    const permIdByCode = new Map(allPerms.map((p) => [p.code, p.id]));
    const permCodeById = new Map(allPerms.map((p) => [p.id, p.code]));

    const hasPermUpdate = body.permissionCodes !== undefined || body.permissionIds !== undefined;
    const resolvedPermIds = new Set<string>();
    if (hasPermUpdate) {
      for (const code of body.permissionCodes ?? []) {
        const id = permIdByCode.get(code);
        if (!id) throw new AppError(400, ErrorCodes.VALIDATION_ERROR, `Unknown permission code: ${code}`);
        resolvedPermIds.add(id);
      }
      for (const id of body.permissionIds ?? []) {
        if (!permCodeById.has(id)) {
          throw new AppError(400, ErrorCodes.VALIDATION_ERROR, `Unknown permission id: ${id}`);
        }
        resolvedPermIds.add(id);
      }

      if (existing.slug === 'super_admin') {
        const mandatory = ['rbac:manage', 'roles:read', 'roles:write', 'permissions:read', 'permissions:assign'];
        for (const m of mandatory) {
          const mId = permIdByCode.get(m);
          if (mId && !resolvedPermIds.has(mId)) {
            throw new AppError(
              409,
              ErrorCodes.CONFLICT,
              `Cannot remove mandatory governance permission '${m}' from super_admin`
            );
          }
        }
      }
    }

    const prevPerms = await app.db.query<{ code: string }>(
      `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?`,
      [existing.id]
    );

    const meta = actorIds(request, auth);
    await app.db.transaction(async (tx) => {
      await tx.run(
        `UPDATE roles SET name_en = ?, name_ar = ?, description = ?, is_branch_scoped = ? WHERE id = ?`,
        [
          body.nameEn ?? existing.name_en,
          body.nameAr ?? existing.name_ar,
          body.description !== undefined ? body.description : existing.description,
          body.isBranchScoped !== undefined ? body.isBranchScoped : Boolean(existing.is_branch_scoped),
          existing.id,
        ]
      );

      if (hasPermUpdate) {
        await tx.run('DELETE FROM role_permissions WHERE role_id = ?', [existing.id]);
        for (const permId of resolvedPermIds) {
          await tx.run(
            'INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
            [existing.id, permId]
          );
        }
      }

      await writeAuditLog(tx, {
        ...meta,
        action: 'role.update',
        resourceType: 'role',
        resourceId: existing.id,
        before: {
          nameEn: existing.name_en,
          nameAr: existing.name_ar,
          isBranchScoped: Boolean(existing.is_branch_scoped),
          permissionCodes: prevPerms.map((p) => p.code),
        },
        after: {
          nameEn: body.nameEn ?? existing.name_en,
          nameAr: body.nameAr ?? existing.name_ar,
          isBranchScoped: body.isBranchScoped ?? Boolean(existing.is_branch_scoped),
          permissionCodes: hasPermUpdate
            ? Array.from(resolvedPermIds).map((id) => permCodeById.get(id))
            : prevPerms.map((p) => p.code),
        },
      });
    });

    const updatedRole = await app.db.get<{
      id: string;
      slug: string;
      name_en: string;
      name_ar: string;
      description: string | null;
      is_system: number | boolean;
      is_branch_scoped: number | boolean;
      created_at: string;
    }>('SELECT * FROM roles WHERE id = ?', [existing.id]);

    const finalPerms = await app.db.query<{ id: string; code: string }>(
      `SELECT p.id, p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? ORDER BY p.code ASC`,
      [existing.id]
    );

    return reply.status(200).send({
      role: {
        id: updatedRole!.id,
        slug: updatedRole!.slug,
        nameEn: updatedRole!.name_en,
        nameAr: updatedRole!.name_ar,
        description: updatedRole!.description,
        isSystem: Boolean(updatedRole!.is_system),
        isBranchScoped: Boolean(updatedRole!.is_branch_scoped),
        permissionIds: finalPerms.map((p) => p.id),
        permissionCodes: finalPerms.map((p) => p.code),
        createdAt: toIso(updatedRole!.created_at),
      },
    });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/super-admin/roles/:id', async (request, reply) => {
    const auth = assertAnyPermission(request.auth, ['roles:write', 'rbac:manage']);
    const existing = await app.db.get<{ id: string; slug: string; is_system: number | boolean }>(
      'SELECT id, slug, is_system FROM roles WHERE id = ?',
      [request.params.id]
    );
    if (!existing) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Role not found');
    }
    if (Boolean(existing.is_system)) {
      throw new AppError(409, ErrorCodes.CONFLICT, 'System roles cannot be deleted');
    }

    const meta = actorIds(request, auth);
    await app.db.transaction(async (tx) => {
      await tx.run('DELETE FROM roles WHERE id = ?', [existing.id]);
      await writeAuditLog(tx, {
        ...meta,
        action: 'role.delete',
        resourceType: 'role',
        resourceId: existing.id,
        before: { id: existing.id, slug: existing.slug },
      });
    });

    return reply.status(200).send({ ok: true });
  });

  // ---------------- Users CRUD, Branch-Scoped Roles & Suspension ----------------
  app.get<{ Querystring: { q?: string; status?: string } }>(
    '/api/v1/super-admin/users',
    async (request, reply) => {
      assertAnyPermission(request.auth, ['users:read', 'rbac:manage']);
      const where: string[] = [];
      const params: unknown[] = [];

      if (request.query.q && request.query.q.trim()) {
        const pattern = `%${request.query.q.trim().toLowerCase()}%`;
        where.push(
          "(LOWER(u.full_name) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ? OR COALESCE(u.phone, '') LIKE ?)"
        );
        params.push(pattern, pattern, pattern);
      }
      if (request.query.status && ['active', 'suspended', 'locked'].includes(request.query.status)) {
        where.push('u.status = ?');
        params.push(request.query.status);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const users = await app.db.query<{
        id: string;
        email: string | null;
        phone: string | null;
        full_name: string;
        preferred_locale: 'ar' | 'en';
        status: 'active' | 'suspended' | 'locked';
        mfa_enabled: number | boolean;
        branch_id: string | null;
        branch_code: string | null;
        branch_name_en: string | null;
        branch_name_ar: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT u.id, u.email, u.phone, u.full_name, u.preferred_locale, u.status,
                u.mfa_enabled, u.branch_id,
                b.code AS branch_code, b.name_en AS branch_name_en, b.name_ar AS branch_name_ar,
                u.created_at, u.updated_at
         FROM users u
         LEFT JOIN branches b ON b.id = u.branch_id
         ${whereSql}
         ORDER BY u.created_at DESC`,
        params
      );

      const userRoles = await app.db.query<{
        id: string;
        user_id: string;
        role_id: string;
        slug: string;
        name_en: string;
        name_ar: string;
        branch_id: string | null;
        branch_code: string | null;
        is_branch_scoped: number | boolean;
      }>(
        `SELECT ur.id, ur.user_id, ur.role_id, r.slug, r.name_en, r.name_ar,
                ur.branch_id, b.code AS branch_code, r.is_branch_scoped
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         LEFT JOIN branches b ON b.id = ur.branch_id`
      );

      const activeSessions = await app.db.query<{ user_id: string; cnt: number }>(
        'SELECT user_id, COUNT(*) AS cnt FROM sessions WHERE revoked_at IS NULL AND expires_at > ? GROUP BY user_id',
        [nowIso()]
      );
      const sessCountMap = new Map(activeSessions.map((s) => [s.user_id, Number(s.cnt)]));

      const rolesByUser = new Map<
        string,
        Array<{
          id: string;
          roleId: string;
          slug: string;
          nameEn: string;
          nameAr: string;
          branchId: string | null;
          branchCode: string | null;
          isBranchScoped: boolean;
        }>
      >();
      for (const ur of userRoles) {
        const list = rolesByUser.get(ur.user_id) ?? [];
        list.push({
          id: ur.id,
          roleId: ur.role_id,
          slug: ur.slug,
          nameEn: ur.name_en,
          nameAr: ur.name_ar,
          branchId: ur.branch_id,
          branchCode: ur.branch_code,
          isBranchScoped: Boolean(ur.is_branch_scoped),
        });
        rolesByUser.set(ur.user_id, list);
      }

      return reply.status(200).send({
        users: users.map((u) => ({
          id: u.id,
          email: u.email,
          phone: u.phone,
          fullName: u.full_name,
          preferredLocale: u.preferred_locale,
          status: u.status,
          mfaEnabled: Boolean(u.mfa_enabled),
          branchId: u.branch_id,
          branchCode: u.branch_code,
          branchNameEn: u.branch_name_en,
          branchNameAr: u.branch_name_ar,
          roles: rolesByUser.get(u.id) ?? [],
          activeSessionsCount: sessCountMap.get(u.id) ?? 0,
          createdAt: toIso(u.created_at),
          updatedAt: toIso(u.updated_at),
        })),
      });
    }
  );

  app.post('/api/v1/super-admin/users', async (request, reply) => {
    const auth = assertAnyPermission(request.auth, ['users:write', 'rbac:manage']);
    const body = userCreateSchema.parse(request.body);
    const email = body.email ? body.email.toLowerCase() : null;
    const phone = body.phone ?? null;

    if (email) {
      const dup = await app.db.get<{ id: string }>('SELECT id FROM users WHERE LOWER(email) = ?', [
        email,
      ]);
      if (dup) throw new AppError(409, ErrorCodes.EMAIL_OR_PHONE_EXISTS, 'Email already registered');
    }
    if (phone) {
      const dup = await app.db.get<{ id: string }>('SELECT id FROM users WHERE phone = ?', [phone]);
      if (dup) throw new AppError(409, ErrorCodes.EMAIL_OR_PHONE_EXISTS, 'Phone already registered');
    }

    const userId = crypto.randomUUID();
    const passwordHash = hashPassword(body.password);
    const now = nowIso();
    const meta = actorIds(request, auth);

    await app.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO users (
          id, email, phone, full_name, password_hash, preferred_locale,
          status, mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json,
          branch_id, failed_login_attempts, locked_until, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, NULL, NULL, ?, 0, NULL, ?, ?)`,
        [
          userId,
          email,
          phone,
          body.fullName,
          passwordHash,
          body.preferredLocale,
          false,
          body.branchId ?? null,
          now,
          now,
        ]
      );

      for (const r of body.roles ?? []) {
        const roleId = r.role_id ?? r.roleId;
        if (!roleId) continue;
        const branchId = r.branch_id !== undefined ? r.branch_id : (r.branchId ?? null);
        await tx.run(
          `INSERT INTO user_roles (id, user_id, role_id, branch_id, assigned_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), userId, roleId, branchId ?? null, auth.user.id, now]
        );
      }

      await writeAuditLog(tx, {
        ...meta,
        action: 'user.create',
        resourceType: 'user',
        resourceId: userId,
        branchId: body.branchId ?? null,
        after: {
          id: userId,
          email,
          phone,
          fullName: body.fullName,
          branchId: body.branchId ?? null,
          roles: body.roles ?? [],
        },
      });
    });

    return reply.status(201).send({
      user: {
        id: userId,
        email,
        phone,
        fullName: body.fullName,
        preferredLocale: body.preferredLocale,
        status: 'active',
        branchId: body.branchId ?? null,
        createdAt: now,
      },
    });
  });

  app.put<{ Params: { id: string } }>('/api/v1/super-admin/users/:id', async (request, reply) => {
    const auth = assertAnyPermission(request.auth, ['users:write', 'rbac:manage']);
    const body = userUpdateSchema.parse(request.body);
    const existing = await app.db.get<{
      id: string;
      email: string | null;
      phone: string | null;
      full_name: string;
      preferred_locale: 'ar' | 'en';
      status: 'active' | 'suspended' | 'locked';
      branch_id: string | null;
    }>('SELECT id, email, phone, full_name, preferred_locale, status, branch_id FROM users WHERE id = ?', [
      request.params.id,
    ]);
    if (!existing) throw new AppError(404, ErrorCodes.NOT_FOUND, 'User not found');

    const nextEmail = body.email !== undefined ? (body.email ? body.email.toLowerCase() : null) : existing.email;
    const nextPhone = body.phone !== undefined ? body.phone : existing.phone;
    if (nextEmail && nextEmail !== existing.email) {
      const dup = await app.db.get<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = ? AND id != ?',
        [nextEmail, existing.id]
      );
      if (dup) throw new AppError(409, ErrorCodes.EMAIL_OR_PHONE_EXISTS, 'Email already in use');
    }
    if (nextPhone && nextPhone !== existing.phone) {
      const dup = await app.db.get<{ id: string }>(
        'SELECT id FROM users WHERE phone = ? AND id != ?',
        [nextPhone, existing.id]
      );
      if (dup) throw new AppError(409, ErrorCodes.EMAIL_OR_PHONE_EXISTS, 'Phone already in use');
    }

    const now = nowIso();
    const meta = actorIds(request, auth);
    await app.db.transaction(async (tx) => {
      const passwordHash = body.password ? hashPassword(body.password) : null;
      if (passwordHash) {
        await tx.run(
          `UPDATE users SET email = ?, phone = ?, full_name = ?, preferred_locale = ?, branch_id = ?, status = ?, password_hash = ?, updated_at = ? WHERE id = ?`,
          [
            nextEmail,
            nextPhone,
            body.fullName ?? existing.full_name,
            body.preferredLocale ?? existing.preferred_locale,
            body.branchId !== undefined ? body.branchId : existing.branch_id,
            body.status ?? existing.status,
            passwordHash,
            now,
            existing.id,
          ]
        );
      } else {
        await tx.run(
          `UPDATE users SET email = ?, phone = ?, full_name = ?, preferred_locale = ?, branch_id = ?, status = ?, updated_at = ? WHERE id = ?`,
          [
            nextEmail,
            nextPhone,
            body.fullName ?? existing.full_name,
            body.preferredLocale ?? existing.preferred_locale,
            body.branchId !== undefined ? body.branchId : existing.branch_id,
            body.status ?? existing.status,
            now,
            existing.id,
          ]
        );
      }

      if (body.status === 'suspended') {
        await tx.run(
          'UPDATE sessions SET revoked_at = ?, revoked_by = ? WHERE user_id = ? AND revoked_at IS NULL',
          [now, auth.user.id, existing.id]
        );
      }

      await writeAuditLog(tx, {
        ...meta,
        action: 'user.update',
        resourceType: 'user',
        resourceId: existing.id,
        before: {
          email: existing.email,
          phone: existing.phone,
          fullName: existing.full_name,
          status: existing.status,
          branchId: existing.branch_id,
        },
        after: {
          email: nextEmail,
          phone: nextPhone,
          fullName: body.fullName ?? existing.full_name,
          status: body.status ?? existing.status,
          branchId: body.branchId !== undefined ? body.branchId : existing.branch_id,
          passwordReset: Boolean(body.password),
        },
      });
    });

    return reply.status(200).send({ ok: true });
  });

  app.put<{ Params: { id: string } }>(
    '/api/v1/super-admin/users/:id/roles',
    async (request, reply) => {
      const auth = assertAnyPermission(request.auth, ['permissions:assign', 'rbac:manage']);
      const body = userRolesAssignSchema.parse(request.body);

      const user = await app.db.get<{ id: string; branch_id: string | null }>(
        'SELECT id, branch_id FROM users WHERE id = ?',
        [request.params.id]
      );
      if (!user) {
        throw new AppError(404, ErrorCodes.NOT_FOUND, 'User not found');
      }

      const normalized = body.roles.map((r) => ({
        roleId: (r.role_id ?? r.roleId)!,
        branchId: (r.branch_id !== undefined ? r.branch_id : r.branchId) ?? null,
      }));

      for (const entry of normalized) {
        const roleRow = await app.db.get<{ id: string; is_branch_scoped: number | boolean }>(
          'SELECT id, is_branch_scoped FROM roles WHERE id = ?',
          [entry.roleId]
        );
        if (!roleRow) {
          throw new AppError(404, ErrorCodes.NOT_FOUND, `Role ${entry.roleId} not found`);
        }
        if (entry.branchId) {
          const branch = await app.db.get<{ id: string }>('SELECT id FROM branches WHERE id = ?', [
            entry.branchId,
          ]);
          if (!branch) {
            throw new AppError(404, ErrorCodes.NOT_FOUND, `Branch ${entry.branchId} not found`);
          }
        }
      }

      const prevRoles = await app.db.query<{ role_id: string; branch_id: string | null }>(
        'SELECT role_id, branch_id FROM user_roles WHERE user_id = ?',
        [user.id]
      );

      const now = nowIso();
      const meta = actorIds(request, auth);

      await app.db.transaction(async (tx) => {
        await tx.run('DELETE FROM user_roles WHERE user_id = ?', [user.id]);
        const seen = new Set<string>();
        let primaryBranch: string | null = null;
        for (const entry of normalized) {
          const key = `${entry.roleId}::${entry.branchId ?? ''}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!primaryBranch && entry.branchId) primaryBranch = entry.branchId;
          await tx.run(
            `INSERT INTO user_roles (id, user_id, role_id, branch_id, assigned_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [crypto.randomUUID(), user.id, entry.roleId, entry.branchId, auth.user.id, now]
          );
        }

        if (primaryBranch !== user.branch_id) {
          await tx.run('UPDATE users SET branch_id = ?, updated_at = ? WHERE id = ?', [
            primaryBranch,
            now,
            user.id,
          ]);
        }

        await writeAuditLog(tx, {
          ...meta,
          action: 'user.roles_assign',
          resourceType: 'user',
          resourceId: user.id,
          before: prevRoles,
          after: normalized,
        });
      });

      const updatedRoles = await app.db.query<{
        id: string;
        role_id: string;
        slug: string;
        name_en: string;
        name_ar: string;
        branch_id: string | null;
        is_branch_scoped: number | boolean;
      }>(
        `SELECT ur.id, ur.role_id, r.slug, r.name_en, r.name_ar, ur.branch_id, r.is_branch_scoped
         FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`,
        [user.id]
      );

      return reply.status(200).send({
        userId: user.id,
        roles: updatedRoles.map((r) => ({
          id: r.id,
          roleId: r.role_id,
          slug: r.slug,
          nameEn: r.name_en,
          nameAr: r.name_ar,
          branchId: r.branch_id,
          isBranchScoped: Boolean(r.is_branch_scoped),
        })),
      });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/super-admin/users/:id/suspend',
    async (request, reply) => {
      const auth = assertAnyPermission(request.auth, ['users:suspend', 'rbac:manage']);
      const body = suspendBodySchema.parse(request.body ?? {});
      const targetId = request.params.id;

      if (targetId === auth.user.id && body.suspended) {
        throw new AppError(409, ErrorCodes.CONFLICT, 'You cannot suspend your own active account');
      }

      const target = await app.db.get<{ id: string; status: string; full_name: string }>(
        'SELECT id, status, full_name FROM users WHERE id = ?',
        [targetId]
      );
      if (!target) {
        throw new AppError(404, ErrorCodes.NOT_FOUND, 'User not found');
      }

      const now = nowIso();
      const nextStatus = body.suspended ? 'suspended' : 'active';
      const meta = actorIds(request, auth);
      let revokedSessionsCount = 0;

      await app.db.transaction(async (tx) => {
        if (body.suspended) {
          await tx.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', [
            'suspended',
            now,
            target.id,
          ]);
          const revRes = await tx.run(
            'UPDATE sessions SET revoked_at = ?, revoked_by = ? WHERE user_id = ? AND revoked_at IS NULL',
            [now, auth.user.id, target.id]
          );
          revokedSessionsCount = revRes.changes;
        } else {
          await tx.run(
            `UPDATE users SET status = 'active', failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
            [now, target.id]
          );
        }

        await writeAuditLog(tx, {
          ...meta,
          action: body.suspended ? 'user.suspend' : 'user.activate',
          resourceType: 'user',
          resourceId: target.id,
          before: { status: target.status },
          after: {
            status: nextStatus,
            reason: body.reason ?? null,
            revokedSessionsCount,
          },
        });
      });

      return reply.status(200).send({
        userId: target.id,
        status: nextStatus,
        revokedSessionsCount,
      });
    }
  );

  // ---------------- Live Session Management ----------------
  app.get<{ Querystring: { includeRevoked?: string; userId?: string } }>(
    '/api/v1/super-admin/sessions',
    async (request, reply) => {
      const auth = assertAnyPermission(request.auth, ['sessions:read', 'rbac:manage']);
      const includeRevoked =
        request.query.includeRevoked === 'true' || request.query.includeRevoked === '1';

      const where: string[] = [];
      const params: unknown[] = [];
      if (!includeRevoked) {
        where.push('s.revoked_at IS NULL');
        where.push('s.expires_at > ?');
        params.push(nowIso());
      }
      if (request.query.userId) {
        where.push('s.user_id = ?');
        params.push(request.query.userId);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

      const rows = await app.db.query<{
        id: string;
        user_id: string;
        user_full_name: string;
        user_email: string | null;
        user_phone: string | null;
        user_status: string;
        ip_address: string | null;
        user_agent: string | null;
        device_label: string | null;
        mfa_state: string;
        impersonator_user_id: string | null;
        impersonator_name: string | null;
        impersonation_id: string | null;
        impersonation_reason: string | null;
        expires_at: string;
        revoked_at: string | null;
        revoked_by: string | null;
        last_seen_at: string;
        created_at: string;
      }>(
        `SELECT s.id, s.user_id,
                u.full_name AS user_full_name, u.email AS user_email, u.phone AS user_phone, u.status AS user_status,
                s.ip_address, s.user_agent, s.device_label, s.mfa_state,
                s.impersonator_user_id, imp_u.full_name AS impersonator_name,
                s.impersonation_id, imp.reason AS impersonation_reason,
                s.expires_at, s.revoked_at, s.revoked_by, s.last_seen_at, s.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN users imp_u ON imp_u.id = s.impersonator_user_id
         LEFT JOIN impersonation_sessions imp ON imp.id = s.impersonation_id
         ${whereSql}
         ORDER BY s.last_seen_at DESC
         LIMIT 250`,
        params
      );

      const nowMs = Date.now();
      return reply.status(200).send({
        sessions: rows.map((s) => {
          const expiresIso = toIso(s.expires_at);
          const revokedIso = toIsoOpt(s.revoked_at);
          const isActive = !revokedIso && new Date(expiresIso).getTime() > nowMs && s.user_status === 'active';
          return {
            id: s.id,
            userId: s.user_id,
            userFullName: s.user_full_name,
            userEmail: s.user_email,
            userPhone: s.user_phone,
            userStatus: s.user_status,
            ipAddress: s.ip_address,
            userAgent: s.user_agent,
            deviceLabel: s.device_label,
            mfaState: s.mfa_state,
            impersonatorUserId: s.impersonator_user_id,
            impersonatorName: s.impersonator_name,
            impersonationId: s.impersonation_id,
            impersonationReason: s.impersonation_reason,
            expiresAt: expiresIso,
            revokedAt: revokedIso,
            revokedBy: s.revoked_by,
            lastSeenAt: toIso(s.last_seen_at),
            createdAt: toIso(s.created_at),
            isActive,
            isCurrent: s.id === auth.sessionId,
          };
        }),
      });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/super-admin/sessions/:id/revoke',
    async (request, reply) => {
      const auth = assertAnyPermission(request.auth, ['sessions:revoke', 'rbac:manage']);
      const targetSession = await app.db.get<{
        id: string;
        user_id: string;
        revoked_at: string | null;
      }>('SELECT id, user_id, revoked_at FROM sessions WHERE id = ?', [request.params.id]);

      if (!targetSession) {
        throw new AppError(404, ErrorCodes.NOT_FOUND, 'Session not found');
      }

      const meta = actorIds(request, auth);
      await app.db.transaction(async (tx) => {
        await revokeSession(tx, targetSession.id, auth.user.id);
        await writeAuditLog(tx, {
          ...meta,
          action: 'session.revoke',
          resourceType: 'session',
          resourceId: targetSession.id,
          after: { targetUserId: targetSession.user_id, revokedBy: auth.user.id },
        });
      });

      return reply.status(200).send({
        ok: true,
        sessionId: targetSession.id,
        revokedAt: nowIso(),
      });
    }
  );

  // ---------------- Immutable Audit Log & Chain Integrity ----------------
  app.get('/api/v1/super-admin/audit-logs', async (request, reply) => {
    assertPermission(request.auth, 'audit:read');
    const query = auditQuerySchema.parse(request.query);

    const where: string[] = [];
    const params: unknown[] = [];

    if (query.action) {
      where.push('LOWER(al.action) LIKE ?');
      params.push(`%${query.action.toLowerCase()}%`);
    }
    if (query.resourceType) {
      where.push('LOWER(al.resource_type) = ?');
      params.push(query.resourceType.toLowerCase());
    }
    if (query.actorUserId) {
      where.push('(al.actor_user_id = ? OR al.effective_user_id = ?)');
      params.push(query.actorUserId, query.actorUserId);
    }
    if (query.from) {
      where.push('al.created_at >= ?');
      params.push(query.from);
    }
    if (query.to) {
      where.push('al.created_at <= ?');
      params.push(query.to);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRow = await app.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM audit_logs al ${whereSql}`,
      params
    );
    const total = Number(countRow?.cnt ?? 0);
    const offset = (query.page - 1) * query.limit;

    const rows = await app.db.query<{
      id: number;
      actor_user_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      effective_user_id: string | null;
      effective_name: string | null;
      effective_email: string | null;
      impersonation_id: string | null;
      action: string;
      resource_type: string;
      resource_id: string | null;
      branch_id: string | null;
      ip_address: string | null;
      user_agent: string | null;
      before_json: string | null;
      after_json: string | null;
      prev_hash: string;
      entry_hash: string;
      created_at: string;
    }>(
      `SELECT al.*,
              au.full_name AS actor_name, au.email AS actor_email,
              eu.full_name AS effective_name, eu.email AS effective_email
       FROM audit_logs al
       LEFT JOIN users au ON au.id = al.actor_user_id
       LEFT JOIN users eu ON eu.id = al.effective_user_id
       ${whereSql}
       ORDER BY al.id DESC
       LIMIT ? OFFSET ?`,
      [...params, query.limit, offset]
    );

    return reply.status(200).send({
      items: rows.map((r) => ({
        id: Number(r.id),
        actorUserId: r.actor_user_id,
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        effectiveUserId: r.effective_user_id,
        effectiveName: r.effective_name,
        effectiveEmail: r.effective_email,
        impersonationId: r.impersonation_id,
        action: r.action,
        resourceType: r.resource_type,
        resourceId: r.resource_id,
        branchId: r.branch_id,
        ipAddress: r.ip_address,
        userAgent: r.user_agent,
        beforeJson: r.before_json,
        afterJson: r.after_json,
        prevHash: r.prev_hash,
        entryHash: r.entry_hash,
        createdAt: toIso(r.created_at),
      })),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    });
  });

  app.get('/api/v1/super-admin/audit-logs/verify', async (request, reply) => {
    assertPermission(request.auth, 'audit:read');
    const result = await verifyAuditChain(app.db);
    return reply.status(200).send(result);
  });

  // ---------------- Audited Impersonation ----------------
  app.post('/api/v1/super-admin/impersonation/start', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const body = impersonateStartSchema.parse(request.body);

    const imp = await startImpersonation(app.db, app.config, auth, {
      targetUserId: body.targetUserId,
      reason: body.reason,
      ttlMinutes: body.ttlMinutes,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
    });

    reply.setCookie(SESSION_COOKIE_NAME, imp.rawToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: app.config.nodeEnv === 'production',
      expires: new Date(imp.expiresAt),
    });

    return reply.status(200).send({
      impersonationId: imp.impersonationId,
      sessionId: imp.sessionId,
      csrfToken: imp.csrfToken,
      expiresAt: imp.expiresAt,
    });
  });

  app.post('/api/v1/super-admin/impersonation/stop', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    await stopImpersonation(app.db, auth, {
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
    });
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.status(200).send({ ok: true });
  });
}
