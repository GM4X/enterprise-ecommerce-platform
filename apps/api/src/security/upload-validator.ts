import crypto from 'node:crypto';
import path from 'node:path';
import { AppError, ErrorCodes, type FileCategory } from '@ecommerce/shared';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ValidatedUpload {
  mimeType: string;
  extension: string;
  sizeBytes: number;
  sha256Hex: string;
  sanitizedFilename: string;
}

interface MagicMatch {
  mimeType: string;
  extension: string;
}

function detectMagicType(buffer: Buffer): MagicMatch | null {
  if (buffer.length < 4) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }

  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', extension: 'pdf' };
  }

  return null;
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'upload');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '.');
  return cleaned.slice(0, 160) || 'upload';
}

export function validateUploadBuffer(params: {
  buffer: Buffer;
  declaredMimeType?: string;
  originalFilename: string;
  category: FileCategory;
}): ValidatedUpload {
  const { buffer, declaredMimeType, originalFilename, category } = params;

  if (!buffer || buffer.length === 0) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Uploaded file is empty');
  }

  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new AppError(
      413,
      ErrorCodes.UPLOAD_TOO_LARGE,
      `File exceeds maximum allowed size of ${MAX_UPLOAD_BYTES} bytes`
    );
  }

  const magic = detectMagicType(buffer);
  if (!magic) {
    throw new AppError(
      415,
      ErrorCodes.UPLOAD_UNSUPPORTED_TYPE,
      'Unsupported file format; only JPEG, PNG, WEBP, and receipt PDFs are allowed'
    );
  }

  if (magic.mimeType === 'application/pdf' && category !== 'receipt') {
    throw new AppError(
      415,
      ErrorCodes.UPLOAD_UNSUPPORTED_TYPE,
      'PDF files are only permitted for payment receipts'
    );
  }

  if (declaredMimeType) {
    const normalizedDeclared = declaredMimeType.split(';')[0]!.trim().toLowerCase();
    const equivalentJpg =
      normalizedDeclared === 'image/jpg' && magic.mimeType === 'image/jpeg';
    const isGenericOctet = normalizedDeclared === 'application/octet-stream';
    if (normalizedDeclared !== magic.mimeType && !equivalentJpg && !isGenericOctet) {
      throw new AppError(
        415,
        ErrorCodes.UPLOAD_MAGIC_MISMATCH,
        `Declared MIME type '${normalizedDeclared}' does not match file signature '${magic.mimeType}'`
      );
    }
  }

  const sha256Hex = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    mimeType: magic.mimeType,
    extension: magic.extension,
    sizeBytes: buffer.length,
    sha256Hex,
    sanitizedFilename: sanitizeFilename(originalFilename),
  };
}
