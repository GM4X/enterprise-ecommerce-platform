import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AppError,
  DELIVERY_TRANSITIONS,
  ErrorCodes,
  ORDER_TRANSITIONS,
  PAYMENT_TRANSITIONS,
  RETURN_TRANSITIONS,
  assertTransition,
  canTransition,
} from '@ecommerce/shared';
import { hashPassword, verifyPassword } from '../../apps/api/src/security/argon2.js';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptMfaSecret,
  encryptMfaSecret,
  generateCurrentTotpCode,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from '../../apps/api/src/security/mfa.js';
import {
  MAX_UPLOAD_BYTES,
  sanitizeFilename,
  validateUploadBuffer,
} from '../../apps/api/src/security/upload-validator.js';

describe('Unit: Argon2id password hashing & verification', () => {
  it('produces PHC Argon2id hashes with unique salts and verifies in constant time', () => {
    const pw = 'Enterprise#2026!';
    const hash1 = hashPassword(pw);
    const hash2 = hashPassword(pw);

    expect(hash1).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(hash1).not.toBe(hash2);
    expect(verifyPassword(pw, hash1)).toBe(true);
    expect(verifyPassword(pw, hash2)).toBe(true);
    expect(verifyPassword('WrongPassword!', hash1)).toBe(false);
  });

  it('rejects tampered or malformed PHC hashes safely', () => {
    const valid = hashPassword('MySecret123!');
    const tampered = valid.slice(0, -2) + (valid.endsWith('AA') ? 'BB' : 'AA');

    expect(verifyPassword('MySecret123!', tampered)).toBe(false);
    expect(verifyPassword('MySecret123!', '')).toBe(false);
    expect(verifyPassword('MySecret123!', '$bcrypt$2b$10$abcdef$ghijkl')).toBe(false);
    expect(verifyPassword('MySecret123!', '$argon2id$v=19$m=0,t=3,p=1$abc$def')).toBe(false);
  });
});

describe('Unit: TOTP MFA, recovery codes & AES-256-GCM secret encryption', () => {
  const keyBytes = crypto.randomBytes(32);

  it('generates TOTP secret, otpauth URI, and validates 6-digit codes', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+=*$/);

    const uri = buildOtpAuthUri('superadmin@example.com', secret);
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain('EnterpriseCommerce');
    expect(uri).toContain(`secret=${secret}`);

    const code = generateCurrentTotpCode(secret);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code)).toBe(true);
    expect(verifyTotpCode(secret, ` ${code} `)).toBe(true);

    const wrongCode = code === '000000' ? '111111' : '000000';
    expect(verifyTotpCode(secret, wrongCode)).toBe(false);
    expect(verifyTotpCode(secret, '12345')).toBe(false);
    expect(verifyTotpCode(secret, 'abcdef')).toBe(false);
  });

  it('encrypts and decrypts MFA secrets with AES-256-GCM and rejects tampering', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const enc1 = encryptMfaSecret(secret, keyBytes);
    const enc2 = encryptMfaSecret(secret, keyBytes);

    expect(enc1).toMatch(/^v1:/);
    expect(enc1).not.toBe(enc2); // distinct 12-byte IVs
    expect(decryptMfaSecret(enc1, keyBytes)).toBe(secret);
    expect(decryptMfaSecret(enc2, keyBytes)).toBe(secret);

    // Wrong key fails authentication tag check
    const wrongKey = crypto.randomBytes(32);
    expect(() => decryptMfaSecret(enc1, wrongKey)).toThrow();

    // Tampered ciphertext fails authentication tag check
    const parts = enc1.split(':');
    const tamperedCipher = Buffer.from(parts[3]!, 'base64');
    tamperedCipher[0] = (tamperedCipher[0]! ^ 0xff) & 0xff;
    const tamperedPayload = [parts[0], parts[1], parts[2], tamperedCipher.toString('base64')].join(':');
    expect(() => decryptMfaSecret(tamperedPayload, keyBytes)).toThrow();

    // Invalid prefix format
    expect(() => decryptMfaSecret('v2:abc:def:ghi', keyBytes)).toThrow();
  });

  it('generates and enforces single-use recovery codes', () => {
    const hmacKey = 'test-session-secret-key';
    const { plaintextCodes, hashesJson } = generateRecoveryCodes(hmacKey, 8);
    expect(plaintextCodes).toHaveLength(8);
    expect(plaintextCodes[0]).toMatch(/^[A-F0-9]{5}-[A-F0-9]{5}$/);

    const targetCode = plaintextCodes[2]!;
    // Case/dash-insensitive consumption
    const first = consumeRecoveryCode(targetCode.toLowerCase().replace('-', ''), hashesJson, hmacKey);
    expect(first.matched).toBe(true);
    expect(JSON.parse(first.remainingHashesJson)).toHaveLength(7);

    // Reusing the same recovery code must fail
    const second = consumeRecoveryCode(targetCode, first.remainingHashesJson, hmacKey);
    expect(second.matched).toBe(false);
    expect(JSON.parse(second.remainingHashesJson)).toHaveLength(7);

    // Bogus code fails
    const invalid = consumeRecoveryCode('ZZZZZ-ZZZZZ', first.remainingHashesJson, hmacKey);
    expect(invalid.matched).toBe(false);
  });
});

describe('Unit: State-machine transition helpers', () => {
  it.each([
    ['order', ORDER_TRANSITIONS, 'pending_confirmation', 'confirmed', true],
    ['order', ORDER_TRANSITIONS, 'ready_for_dispatch', 'out_for_delivery', true],
    ['order', ORDER_TRANSITIONS, 'cancelled', 'confirmed', false],
    ['order', ORDER_TRANSITIONS, 'pending_confirmation', 'completed', false],
    ['payment', PAYMENT_TRANSITIONS, 'awaiting_transfer', 'under_verification', true],
    ['payment', PAYMENT_TRANSITIONS, 'under_verification', 'paid', true],
    ['payment', PAYMENT_TRANSITIONS, 'awaiting_transfer', 'paid', false],
    ['payment', PAYMENT_TRANSITIONS, 'expired', 'paid', false],
    ['payment', PAYMENT_TRANSITIONS, 'paid', 'partially_refunded', true],
    ['delivery', DELIVERY_TRANSITIONS, 'assigned', 'accepted', true],
    ['delivery', DELIVERY_TRANSITIONS, 'timed_out', 'assigned', true],
    ['delivery', DELIVERY_TRANSITIONS, 'delivered', 'failed', false],
    ['return', RETURN_TRANSITIONS, 'requested', 'approved', true],
    ['return', RETURN_TRANSITIONS, 'rejected', 'refunded', false],
  ] as const)(
    '%s transition %s -> %s expected %s',
    (domain, map, from, to, expected) => {
      expect(canTransition(map as Record<string, readonly string[]>, from, to)).toBe(expected);
      if (expected) {
        expect(() =>
          assertTransition(domain, map as Record<string, readonly string[]>, from, to)
        ).not.toThrow();
      } else {
        try {
          assertTransition(domain, map as Record<string, readonly string[]>, from, to);
          expect.fail('Expected assertTransition to throw');
        } catch (err) {
          expect(err).toBeInstanceOf(AppError);
          const appErr = err as AppError;
          expect(appErr.statusCode).toBe(409);
          expect(appErr.code).toBe(ErrorCodes.INVALID_STATE_TRANSITION);
        }
      }
    }
  );
});

describe('Unit: Magic-byte upload validator', () => {
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const validWebp = Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
    Buffer.from([0x56, 0x50, 0x38, 0x20]),
  ]);
  const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'ascii');

  it('accepts valid JPEG, PNG, WEBP, and receipt PDF files and computes SHA-256', () => {
    const pngRes = validateUploadBuffer({
      buffer: validPng,
      declaredMimeType: 'image/png',
      originalFilename: 'slip.png',
      category: 'receipt',
    });
    expect(pngRes.mimeType).toBe('image/png');
    expect(pngRes.extension).toBe('png');
    expect(pngRes.sha256Hex).toHaveLength(64);

    const jpgRes = validateUploadBuffer({
      buffer: validJpeg,
      declaredMimeType: 'image/jpg',
      originalFilename: 'photo.JPG',
      category: 'product',
    });
    expect(jpgRes.mimeType).toBe('image/jpeg');
    expect(jpgRes.extension).toBe('jpg');

    const webpRes = validateUploadBuffer({
      buffer: validWebp,
      declaredMimeType: 'image/webp',
      originalFilename: 'banner.webp',
      category: 'banner',
    });
    expect(webpRes.mimeType).toBe('image/webp');
    expect(webpRes.extension).toBe('webp');

    const pdfRes = validateUploadBuffer({
      buffer: validPdf,
      declaredMimeType: 'application/pdf',
      originalFilename: 'bank-transfer.pdf',
      category: 'receipt',
    });
    expect(pdfRes.mimeType).toBe('application/pdf');
    expect(pdfRes.extension).toBe('pdf');
  });

  it('rejects PDF uploads for non-receipt categories', () => {
    expect(() =>
      validateUploadBuffer({
        buffer: validPdf,
        declaredMimeType: 'application/pdf',
        originalFilename: 'doc.pdf',
        category: 'product',
      })
    ).toThrowError(AppError);

    try {
      validateUploadBuffer({
        buffer: validPdf,
        declaredMimeType: 'application/pdf',
        originalFilename: 'doc.pdf',
        category: 'pod',
      });
    } catch (err) {
      expect((err as AppError).statusCode).toBe(415);
      expect((err as AppError).code).toBe(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE);
    }
  });

  it('rejects spoofed MIME types and polyglot/script payloads', () => {
    // PNG magic bytes claiming image/jpeg
    try {
      validateUploadBuffer({
        buffer: validPng,
        declaredMimeType: 'image/jpeg',
        originalFilename: 'fake.jpg',
        category: 'receipt',
      });
      expect.fail('Expected UPLOAD_MAGIC_MISMATCH');
    } catch (err) {
      expect((err as AppError).statusCode).toBe(415);
      expect((err as AppError).code).toBe(ErrorCodes.UPLOAD_MAGIC_MISMATCH);
    }

    // HTML/JS polyglot disguised as PNG
    const htmlPolyglot = Buffer.from('<html><script>alert(1)</script></html>\x89PNG\r\n\x1a\n', 'utf8');
    try {
      validateUploadBuffer({
        buffer: htmlPolyglot,
        declaredMimeType: 'image/png',
        originalFilename: 'xss.png',
        category: 'receipt',
      });
      expect.fail('Expected UPLOAD_UNSUPPORTED_TYPE');
    } catch (err) {
      expect((err as AppError).statusCode).toBe(415);
      expect((err as AppError).code).toBe(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE);
    }

    // Windows PE executable disguised as JPG
    const exePayload = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'ascii');
    expect(() =>
      validateUploadBuffer({
        buffer: exePayload,
        declaredMimeType: 'image/jpeg',
        originalFilename: 'malware.jpg',
        category: 'product',
      })
    ).toThrowError(AppError);
  });

  it('rejects empty and oversized (>5MB) buffers and sanitizes filenames', () => {
    expect(() =>
      validateUploadBuffer({
        buffer: Buffer.alloc(0),
        originalFilename: 'empty.png',
        category: 'receipt',
      })
    ).toThrowError(AppError);

    const oversized = Buffer.concat([validPng, Buffer.alloc(MAX_UPLOAD_BYTES)]);
    try {
      validateUploadBuffer({
        buffer: oversized,
        declaredMimeType: 'image/png',
        originalFilename: 'huge.png',
        category: 'receipt',
      });
      expect.fail('Expected UPLOAD_TOO_LARGE');
    } catch (err) {
      expect((err as AppError).statusCode).toBe(413);
      expect((err as AppError).code).toBe(ErrorCodes.UPLOAD_TOO_LARGE);
    }

    expect(sanitizeFilename('../../etc/passwd<script>.png')).toBe('passwd_script_.png');
  });
});
