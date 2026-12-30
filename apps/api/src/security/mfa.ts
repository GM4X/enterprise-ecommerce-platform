import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';

const TOTP_ISSUER = 'EnterpriseCommerce';
const TOTP_PERIOD = 30;
const TOTP_DIGITS = 6;

export function encryptMfaSecret(secretBase32: string, keyBytes: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptMfaSecret(payload: string, keyBytes: Buffer): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted MFA secret format');
  }
  const iv = Buffer.from(parts[1]!, 'base64');
  const authTag = Buffer.from(parts[2]!, 'base64');
  const ciphertext = Buffer.from(parts[3]!, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function generateTotpSecret(): string {
  const secret = new OTPAuth.Secret({ size: 20 });
  return secret.base32;
}

export function buildTotpInstance(accountLabel: string, secretBase32: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: accountLabel,
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

export function buildOtpAuthUri(accountLabel: string, secretBase32: string): string {
  return buildTotpInstance(accountLabel, secretBase32).toString();
}

export function verifyTotpCode(secretBase32: string, code: string, window = 1): boolean {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) return false;

  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: 'verify',
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({ token: normalized, window });
  return delta !== null;
}

export function generateCurrentTotpCode(secretBase32: string): string {
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: 'gen',
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  return totp.generate();
}

function hashRecoveryCode(code: string, hmacKey: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHmac('sha256', hmacKey).update(normalized, 'utf8').digest('hex');
}

export function generateRecoveryCodes(
  hmacKey: string,
  count = 8
): { plaintextCodes: string[]; hashesJson: string } {
  const plaintextCodes: string[] = [];
  const hashes: string[] = [];

  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
    plaintextCodes.push(formatted);
    hashes.push(hashRecoveryCode(formatted, hmacKey));
  }

  return {
    plaintextCodes,
    hashesJson: JSON.stringify(hashes),
  };
}

export function consumeRecoveryCode(
  inputCode: string,
  hashesJson: string | null,
  hmacKey: string
): { matched: boolean; remainingHashesJson: string } {
  if (!hashesJson) {
    return { matched: false, remainingHashesJson: '[]' };
  }

  let hashes: string[] = [];
  try {
    const parsed = JSON.parse(hashesJson);
    if (Array.isArray(parsed)) {
      hashes = parsed.filter((x): x is string => typeof x === 'string');
    }
  } catch {
    return { matched: false, remainingHashesJson: '[]' };
  }

  const candidateHex = hashRecoveryCode(inputCode, hmacKey);
  const candidateBuf = Buffer.from(candidateHex, 'hex');

  let matchedIndex = -1;
  for (let i = 0; i < hashes.length; i++) {
    const itemBuf = Buffer.from(hashes[i]!, 'hex');
    if (
      itemBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(itemBuf, candidateBuf)
    ) {
      matchedIndex = i;
      break;
    }
  }

  if (matchedIndex === -1) {
    return { matched: false, remainingHashesJson: JSON.stringify(hashes) };
  }

  const remaining = hashes.filter((_, idx) => idx !== matchedIndex);
  return {
    matched: true,
    remainingHashesJson: JSON.stringify(remaining),
  };
}
