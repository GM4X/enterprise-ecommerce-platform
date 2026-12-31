import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCodes, nowIso } from '@ecommerce/shared';
import { SqliteDbClient } from '../../apps/api/src/db/sqlite-client.js';
import { SEED_ACCOUNTS_DOC, SEED_IDS } from '../../apps/api/src/db/seed.js';
import { hashPassword } from '../../apps/api/src/security/argon2.js';
import { verifyAuditChain } from '../../apps/api/src/security/audit.js';
import {
  startImpersonation,
  stopImpersonation,
} from '../../apps/api/src/security/impersonation.js';
import { generateCurrentTotpCode } from '../../apps/api/src/security/mfa.js';
import {
  resolveSessionByRawToken,
  revokeSession,
} from '../../apps/api/src/security/sessions.js';
import {
  createTestContext,
  extractRawSidValue,
  extractSidCookie,
  type TestContext,
} from '../helpers/test-env.js';

describe('Security: Auth, MFA, CSRF, Live Sessions, Impersonation, Audit Log & File Serving', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('enforces MFA pending_verify gating (403 MFA_REQUIRED) and unlocks after TOTP verify', async () => {
    const loginRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'superadmin@example.com',
        password: 'Admin@123456!',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const loginBody = loginRes.json() as { mfaState: string; csrfToken: string };
    expect(loginBody.mfaState).toBe('pending_verify');

    const sidCookie = extractSidCookie(loginRes.headers['set-cookie']);
    expect(sidCookie).toContain('sid=');

    // Allowed while pending_verify: /auth/me
    const mePending = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: sidCookie },
    });
    expect(mePending.statusCode).toBe(200);

    // Blocked while pending_verify: protected resource (GET & POST)
    const blockedGet = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/account/addresses',
      headers: { cookie: sidCookie },
    });
    expect(blockedGet.statusCode).toBe(403);
    expect(blockedGet.json().error.code).toBe(ErrorCodes.MFA_REQUIRED);

    const blockedPost = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/account/addresses',
      headers: {
        cookie: sidCookie,
        'x-csrf-token': loginBody.csrfToken,
      },
      payload: {
        label: 'HQ',
        governorate: 'Sanaa',
        district: 'Al-Sabeen',
        area: 'Hadda',
        street: 'Main St',
      },
    });
    expect(blockedPost.statusCode).toBe(403);
    expect(blockedPost.json().error.code).toBe(ErrorCodes.MFA_REQUIRED);

    // Wrong TOTP fails
    const badVerify = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify',
      headers: {
        cookie: sidCookie,
        'x-csrf-token': loginBody.csrfToken,
      },
      payload: { code: '000000' },
    });
    expect(badVerify.statusCode).toBe(401);
    expect(badVerify.json().error.code).toBe(ErrorCodes.MFA_INVALID_CODE);

    // Valid TOTP unlocks session
    const validTotp = generateCurrentTotpCode(SEED_ACCOUNTS_DOC.devTotpSecretBase32);
    const verifyRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify',
      headers: {
        cookie: sidCookie,
        'x-csrf-token': loginBody.csrfToken,
      },
      payload: { code: validTotp },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().mfaState).toBe('verified');

    const unlockedGet = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/account/addresses',
      headers: { cookie: sidCookie },
    });
    expect(unlockedGet.statusCode).toBe(200);
  });

  it('enforces MFA pending_setup gating for sensitive roles without MFA enabled', async () => {
    const newFinanceId = crypto.randomUUID();
    const now = nowIso();
    const financeRole = await ctx.db.get<{ id: string }>(
      "SELECT id FROM roles WHERE slug = 'finance_verifier'"
    );
    await ctx.db.run(
      `INSERT INTO users (
        id, email, phone, full_name, password_hash, preferred_locale,
        status, mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json,
        branch_id, failed_login_attempts, locked_until, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'en', 'active', 0, NULL, NULL, NULL, 0, NULL, ?, ?)`,
      [
        newFinanceId,
        'finance.nomfa@example.com',
        '+967770009901',
        'No MFA Finance',
        hashPassword('FinanceNoMfa@123!'),
        now,
        now,
      ]
    );
    await ctx.db.run(
      `INSERT INTO user_roles (id, user_id, role_id, branch_id, assigned_by, created_at)
       VALUES (?, ?, ?, NULL, NULL, ?)`,
      [crypto.randomUUID(), newFinanceId, financeRole!.id, now]
    );

    const loginRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'finance.nomfa@example.com',
        password: 'FinanceNoMfa@123!',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { mfaState, csrfToken } = loginRes.json() as { mfaState: string; csrfToken: string };
    expect(mfaState).toBe('pending_setup');
    const sidCookie = extractSidCookie(loginRes.headers['set-cookie']);

    const gated = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/account/addresses',
      headers: { cookie: sidCookie },
    });
    expect(gated.statusCode).toBe(403);
    expect(gated.json().error.code).toBe(ErrorCodes.MFA_SETUP_REQUIRED);

    const setupRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/setup',
      headers: { cookie: sidCookie, 'x-csrf-token': csrfToken },
    });
    expect(setupRes.statusCode).toBe(200);
    const { secretBase32 } = setupRes.json() as { secretBase32: string };

    const code = generateCurrentTotpCode(secretBase32);
    const enableRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enable',
      headers: { cookie: sidCookie, 'x-csrf-token': csrfToken },
      payload: { code },
    });
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.json().recoveryCodes).toHaveLength(8);

    const afterEnable = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/account/addresses',
      headers: { cookie: sidCookie },
    });
    expect(afterEnable.statusCode).toBe(200);
  });

  it('enforces CSRF on all session mutations including POST /auth/logout', async () => {
    const loginRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'customer@example.com',
        password: 'Customer@123456!',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { csrfToken } = loginRes.json() as { csrfToken: string };
    const sidCookie = extractSidCookie(loginRes.headers['set-cookie']);

    // Missing CSRF on resource mutation
    const missingCsrf = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/account/addresses',
      headers: { cookie: sidCookie },
      payload: {
        label: 'Home',
        governorate: 'Sanaa',
        district: 'Al-Sabeen',
        area: 'Hadda',
        street: 'St 1',
      },
    });
    expect(missingCsrf.statusCode).toBe(403);
    expect(missingCsrf.json().error.code).toBe(ErrorCodes.CSRF_INVALID);

    // Invalid CSRF on resource mutation
    const badCsrf = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/account/addresses',
      headers: { cookie: sidCookie, 'x-csrf-token': 'wrong-csrf-token-value' },
      payload: {
        label: 'Home',
        governorate: 'Sanaa',
        district: 'Al-Sabeen',
        area: 'Hadda',
        street: 'St 1',
      },
    });
    expect(badCsrf.statusCode).toBe(403);
    expect(badCsrf.json().error.code).toBe(ErrorCodes.CSRF_INVALID);

    // Missing CSRF on POST /auth/logout MUST return 403
    const logoutNoCsrf = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: sidCookie },
    });
    expect(logoutNoCsrf.statusCode).toBe(403);
    expect(logoutNoCsrf.json().error.code).toBe(ErrorCodes.CSRF_INVALID);

    // Invalid CSRF on POST /auth/logout MUST return 403
    const logoutBadCsrf = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: sidCookie, 'x-csrf-token': 'invalid' },
    });
    expect(logoutBadCsrf.statusCode).toBe(403);

    // Session is still valid before proper logout
    const stillActive = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: sidCookie },
    });
    expect(stillActive.statusCode).toBe(200);

    // Valid CSRF on POST /auth/logout succeeds and invalidates session
    const logoutOk = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: sidCookie, 'x-csrf-token': csrfToken },
    });
    expect(logoutOk.statusCode).toBe(200);

    const afterLogout = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: sidCookie },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('invalidates the very next request immediately when a live session is revoked', async () => {
    const loginRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'catalog@example.com',
        password: 'Catalog@123456!',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const sidCookie = extractSidCookie(loginRes.headers['set-cookie']);
    const rawSid = extractRawSidValue(sidCookie);

    const resolvedBefore = await resolveSessionByRawToken(ctx.db, rawSid);
    expect(resolvedBefore).not.toBeNull();

    const okBefore = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: sidCookie },
    });
    expect(okBefore.statusCode).toBe(200);

    // Server-side revocation
    await revokeSession(ctx.db, resolvedBefore!.sessionId, SEED_IDS.users.superAdmin);

    // Very next request fails with 401 immediately
    const rejectedAfter = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: sidCookie },
    });
    expect(rejectedAfter.statusCode).toBe(401);
    expect(rejectedAfter.json().error.code).toBe(ErrorCodes.UNAUTHORIZED);
  });

  it('enforces impersonation guards and records dual actor attribution in audit_logs', async () => {
    // Login & MFA-verify super_admin
    const loginRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'superadmin@example.com',
        password: 'Admin@123456!',
      },
    });
    const { csrfToken } = loginRes.json() as { csrfToken: string };
    const adminCookie = extractSidCookie(loginRes.headers['set-cookie']);

    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify',
      headers: { cookie: adminCookie, 'x-csrf-token': csrfToken },
      payload: { code: generateCurrentTotpCode(SEED_ACCOUNTS_DOC.devTotpSecretBase32) },
    });

    const superAdminAuth = await resolveSessionByRawToken(ctx.db, extractRawSidValue(adminCookie));
    expect(superAdminAuth).not.toBeNull();

    // Create a second super_admin user to test CANNOT_IMPERSONATE_SUPER_ADMIN
    const secondSuperId = crypto.randomUUID();
    const superRole = await ctx.db.get<{ id: string }>(
      "SELECT id FROM roles WHERE slug = 'super_admin'"
    );
    const now = nowIso();
    await ctx.db.run(
      `INSERT INTO users (
        id, email, phone, full_name, password_hash, preferred_locale,
        status, mfa_enabled, branch_id, failed_login_attempts, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'en', 'active', 0, NULL, 0, ?, ?)`,
      [
        secondSuperId,
        'superadmin2@example.com',
        '+967770009902',
        'Second Super Admin',
        hashPassword('Admin2@123456!'),
        now,
        now,
      ]
    );
    await ctx.db.run(
      `INSERT INTO user_roles (id, user_id, role_id, branch_id, assigned_by, created_at)
       VALUES (?, ?, ?, NULL, NULL, ?)`,
      [crypto.randomUUID(), secondSuperId, superRole!.id, now]
    );

    // Guard 1: CANNOT_IMPERSONATE_SUPER_ADMIN
    await expect(
      startImpersonation(ctx.db, ctx.config, superAdminAuth!, {
        targetUserId: secondSuperId,
        reason: 'Forbidden target check',
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCodes.CANNOT_IMPERSONATE_SUPER_ADMIN,
    });

    // Valid impersonation of customer
    const imp = await startImpersonation(ctx.db, ctx.config, superAdminAuth!, {
      targetUserId: SEED_IDS.users.customer,
      reason: 'Diagnose customer checkout issue',
      ttlMinutes: 15,
    });

    const impAuth = await resolveSessionByRawToken(ctx.db, imp.rawToken);
    expect(impAuth).not.toBeNull();
    expect(impAuth!.user.id).toBe(SEED_IDS.users.customer);
    expect(impAuth!.user.impersonation?.impersonatorUserId).toBe(SEED_IDS.users.superAdmin);

    // Guard 2: NESTED_IMPERSONATION_FORBIDDEN
    await expect(
      startImpersonation(ctx.db, ctx.config, impAuth!, {
        targetUserId: SEED_IDS.users.catalogManager,
        reason: 'Nested attempt',
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCodes.NESTED_IMPERSONATION_FORBIDDEN,
    });

    // Performing an audited action under impersonation writes dual attribution
    const impCookie = `sid=${imp.rawToken}`;
    const logoutImp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: impCookie, 'x-csrf-token': imp.csrfToken },
    });
    expect(logoutImp.statusCode).toBe(200);

    const dualAudit = await ctx.db.get<{
      actor_user_id: string;
      effective_user_id: string;
      impersonation_id: string;
      action: string;
    }>(
      `SELECT actor_user_id, effective_user_id, impersonation_id, action
       FROM audit_logs
       WHERE impersonation_id = ? AND action = 'auth.logout'
       ORDER BY id DESC LIMIT 1`,
      [imp.impersonationId]
    );
    expect(dualAudit).toBeDefined();
    expect(dualAudit!.actor_user_id).toBe(SEED_IDS.users.superAdmin);
    expect(dualAudit!.effective_user_id).toBe(SEED_IDS.users.customer);
    expect(dualAudit!.impersonation_id).toBe(imp.impersonationId);

    // Also test stopImpersonation on a fresh impersonation session
    const imp2 = await startImpersonation(ctx.db, ctx.config, superAdminAuth!, {
      targetUserId: SEED_IDS.users.supportAgent,
      reason: 'Verify stopImpersonation flow',
    });
    const imp2Auth = await resolveSessionByRawToken(ctx.db, imp2.rawToken);
    await stopImpersonation(ctx.db, imp2Auth!, { ipAddress: '127.0.0.1' });
    expect(await resolveSessionByRawToken(ctx.db, imp2.rawToken)).toBeNull();
  });

  it('prevents UPDATE/DELETE on audit_logs via DB triggers and detects chain tampering', async () => {
    const chainOk = await verifyAuditChain(ctx.db);
    expect(chainOk.valid).toBe(true);
    expect(chainOk.count).toBeGreaterThan(0);

    await expect(
      ctx.db.run("UPDATE audit_logs SET action = 'tampered.action' WHERE id = 1")
    ).rejects.toThrow(/audit_logs is immutable/);

    await expect(ctx.db.run('DELETE FROM audit_logs WHERE id = 1')).rejects.toThrow(
      /audit_logs is immutable/
    );

    // Simulate out-of-band storage tampering on an isolated copy of the SQLite file
    const tamperedCopyPath = path.join(ctx.tempDir, 'tampered-copy.sqlite');
    await ctx.db.exec(`VACUUM INTO '${tamperedCopyPath.replace(/'/g, "''")}'`);
    expect(fs.existsSync(tamperedCopyPath)).toBe(true);

    const copyDb = new SqliteDbClient(tamperedCopyPath);
    try {
      expect((await verifyAuditChain(copyDb)).valid).toBe(true);
      await copyDb.exec('DROP TRIGGER trg_audit_logs_no_update;');
      await copyDb.run("UPDATE audit_logs SET action = 'forged.action' WHERE id = 1");

      const tamperedResult = await verifyAuditChain(copyDb);
      expect(tamperedResult.valid).toBe(false);
      expect(tamperedResult.brokenAtId).toBe(1);
    } finally {
      await copyDb.close();
    }
  });

  it('neutralizes SQLi and XSS payloads and emits baseline security headers', async () => {
    // SQLi attempt in login
    const sqliLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: "' OR '1'='1' --",
        password: "' OR '1'='1",
      },
    });
    expect(sqliLogin.statusCode).toBe(401);

    // Register a new user and store XSS + SQLi payloads safely via parameterized address endpoints
    const regRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'sqli.tester@example.com',
        fullName: "O'Reilly <script>alert(1)</script>",
        password: 'StrongPassword#2026',
        preferredLocale: 'en',
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { csrfToken } = regRes.json() as { csrfToken: string };
    const sidCookie = extractSidCookie(regRes.headers['set-cookie']);

    const xssPayload = '<img src=x onerror=alert("xss")>';
    const sqliStreet = "Main St'; DROP TABLE users; --";
    const addrRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/account/addresses',
      headers: { cookie: sidCookie, 'x-csrf-token': csrfToken },
      payload: {
        label: 'Home',
        governorate: 'Sanaa',
        district: 'Al-Sabeen',
        area: 'Hadda',
        street: sqliStreet,
        notes: xssPayload,
      },
    });
    expect(addrRes.statusCode).toBe(201);
    expect(addrRes.headers['x-content-type-options']).toBe('nosniff');
    expect(addrRes.headers['x-frame-options']).toBe('DENY');
    expect(addrRes.headers['content-type']).toContain('application/json');
    expect(addrRes.json().address.street).toBe(sqliStreet);
    expect(addrRes.json().address.notes).toBe(xssPayload);

    // Confirm users table is intact
    const userCount = await ctx.db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users');
    expect(userCount!.cnt).toBeGreaterThanOrEqual(10);
  });

  it('serves private uploaded files only to authorized actors with nosniff and CSP default-src none', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const stored = await ctx.storage.putObject({
      category: 'logo',
      extension: 'png',
      buffer: pngBytes,
    });

    const fileId = crypto.randomUUID();
    await ctx.db.run(
      `INSERT INTO uploaded_files (
        id, storage_key, category, original_filename, mime_type,
        size_bytes, sha256_hex, uploaded_by, is_public, created_at
      ) VALUES (?, ?, 'logo', 'private-doc.png', 'image/png', ?, ?, ?, 0, ?)`,
      [
        fileId,
        stored.storageKey,
        pngBytes.length,
        crypto.createHash('sha256').update(pngBytes).digest('hex'),
        SEED_IDS.users.customer,
        nowIso(),
      ]
    );

    // Unauthenticated rejected with 401
    const unauth = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/files/${fileId}`,
    });
    expect(unauth.statusCode).toBe(401);

    // Different user without files:read_all rejected with 403
    const courierLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'courier1@example.com', password: 'Courier@123456!' },
    });
    const courierCookie = extractSidCookie(courierLogin.headers['set-cookie']);
    const otherUserGet = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/files/${fileId}`,
      headers: { cookie: courierCookie },
    });
    expect(otherUserGet.statusCode).toBe(403);

    // Uploader succeeds with strict security headers
    const custLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: 'customer@example.com', password: 'Customer@123456!' },
    });
    const custCookie = extractSidCookie(custLogin.headers['set-cookie']);
    const okGet = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/files/${fileId}`,
      headers: { cookie: custCookie },
    });
    expect(okGet.statusCode).toBe(200);
    expect(okGet.headers['content-type']).toBe('image/png');
    expect(okGet.headers['x-content-type-options']).toBe('nosniff');
    expect(okGet.headers['content-security-policy']).toBe("default-src 'none'");
    expect(okGet.rawPayload.equals(pngBytes)).toBe(true);
  });

  it('logs in all roles directly as verified when ENFORCE_MFA=false (production default)', async () => {
    const noMfaCtx = await createTestContext({ ENFORCE_MFA: 'false' });
    try {
      for (const creds of [
        { identifier: 'superadmin@example.com', password: 'Admin@123456!' },
        { identifier: 'owner@example.com', password: 'Owner@123456!' },
        { identifier: 'finance@example.com', password: 'Finance@123456!' },
      ]) {
        const res = await noMfaCtx.app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: creds,
        });
        expect(res.statusCode).toBe(200);
        expect(res.json().mfaState).toBe('verified');

        const cookie = extractSidCookie(res.headers['set-cookie']);
        const adminRes = await noMfaCtx.app.inject({
          method: 'GET',
          url: '/api/v1/orders',
          headers: { cookie },
        });
        expect(adminRes.statusCode).toBe(200);
      }
    } finally {
      await noMfaCtx.cleanup();
    }
  });
});
