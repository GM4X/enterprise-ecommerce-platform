import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { AppError, ErrorCodes, nowIso, type FileCategory } from '@ecommerce/shared';
import { assertAnyPermission, assertAuthenticated } from '../security/rbac.js';
import { validateUploadBuffer } from '../security/upload-validator.js';

interface UploadedFileRow {
  id: string;
  storage_key: string;
  category: FileCategory;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_hex: string;
  uploaded_by: string | null;
  is_public: number | boolean;
  created_at: string;
}

function safeTokenCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const ALLOWED_UPLOAD_CATEGORIES = new Set<FileCategory>([
  'logo',
  'product',
  'banner',
  'qr',
  'receipt',
  'pod',
]);

const PUBLIC_MEDIA_CATEGORIES = new Set<FileCategory>(['logo', 'product', 'banner', 'qr']);

export async function filesRoutes(app: FastifyInstance): Promise<void> {
  app.post<{
    Querystring: { category?: string };
  }>('/api/v1/files/upload', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const rawCat = (request.query.category ?? 'product').trim() as FileCategory;
    if (!ALLOWED_UPLOAD_CATEGORIES.has(rawCat)) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Invalid file category');
    }

    if (PUBLIC_MEDIA_CATEGORIES.has(rawCat)) {
      assertAnyPermission(request.auth, [
        'business:write',
        'catalog:write',
        'banners:write',
        'themes:write',
        'payments:configure',
        'files:upload',
      ]);
    } else {
      assertAnyPermission(request.auth, ['files:upload', 'courier:self', 'orders:manage']);
    }

    const filePart = await request.file();
    if (!filePart) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Multipart file field is required');
    }

    const buffer = await filePart.toBuffer();
    const validated = validateUploadBuffer({
      buffer,
      declaredMimeType: filePart.mimetype,
      originalFilename: filePart.filename || `${rawCat}.png`,
      category: rawCat,
    });

    const stored = await app.storage.putObject({
      category: rawCat,
      extension: validated.extension,
      buffer,
    });

    const fileId = crypto.randomUUID();
    const isPublic = PUBLIC_MEDIA_CATEGORIES.has(rawCat);
    await app.db.run(
      `INSERT INTO uploaded_files (
        id, storage_key, category, original_filename, mime_type,
        size_bytes, sha256_hex, uploaded_by, is_public, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        fileId,
        stored.storageKey,
        rawCat,
        validated.sanitizedFilename,
        validated.mimeType,
        validated.sizeBytes,
        validated.sha256Hex,
        auth.user.id,
        isPublic,
        nowIso(),
      ]
    );

    return reply.status(201).send({
      fileId,
      url: `/api/v1/files/${fileId}`,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      category: rawCat,
    });
  });

  app.get<{
    Params: { id: string };
    Querystring: { orderNumber?: string; token?: string };
  }>('/api/v1/files/:id', async (request, reply) => {
    const file = await app.db.get<UploadedFileRow>(
      'SELECT * FROM uploaded_files WHERE id = ?',
      [request.params.id]
    );
    if (!file) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'File not found');
    }

    let authorized = Boolean(file.is_public);

    // 1. Authenticated user authorization
    if (!authorized && request.auth) {
      const auth = assertAuthenticated(request.auth);
      const perms = new Set(auth.user.permissions);
      if (
        perms.has('files:read_all') ||
        perms.has('payments:verify') ||
        perms.has('orders:manage') ||
        file.uploaded_by === auth.user.id
      ) {
        authorized = true;
      } else if (file.category === 'receipt') {
        const ownedReceipt = await app.db.get<{ id: string }>(
          `SELECT pr.id
           FROM payment_receipts pr
           JOIN payment_transactions pt ON pt.id = pr.payment_transaction_id
           JOIN orders o ON o.id = pt.order_id
           WHERE pr.uploaded_file_id = ? AND o.user_id = ?`,
          [file.id, auth.user.id]
        );
        if (ownedReceipt) authorized = true;
      } else if (file.category === 'pod') {
        const ownedPod = await app.db.get<{ id: string }>(
          `SELECT ca.id
           FROM courier_assignments ca
           JOIN orders o ON o.id = ca.order_id
           LEFT JOIN couriers c ON c.id = ca.courier_id
           WHERE ca.pod_file_id = ? AND (o.user_id = ? OR c.user_id = ?)`,
          [file.id, auth.user.id, auth.user.id]
        );
        if (ownedPod) authorized = true;
      }
    }

    // 2. Guest token-scoped authorization strictly for receipts & PODs
    if (!authorized && (file.category === 'receipt' || file.category === 'pod')) {
      const qOrderNumber =
        request.query.orderNumber ??
        (typeof request.headers['x-order-number'] === 'string'
          ? request.headers['x-order-number']
          : undefined);
      const qToken =
        request.query.token ??
        (typeof request.headers['x-tracking-token'] === 'string'
          ? request.headers['x-tracking-token']
          : undefined);

      if (qOrderNumber && qToken) {
        const order = await app.db.get<{ id: string; tracking_token: string }>(
          'SELECT id, tracking_token FROM orders WHERE order_number = ?',
          [qOrderNumber.trim()]
        );
        if (order && safeTokenCompare(order.tracking_token, qToken.trim())) {
          if (file.category === 'receipt') {
            const matchReceipt = await app.db.get<{ id: string }>(
              `SELECT pr.id
               FROM payment_receipts pr
               JOIN payment_transactions pt ON pt.id = pr.payment_transaction_id
               WHERE pr.uploaded_file_id = ? AND pt.order_id = ?`,
              [file.id, order.id]
            );
            if (matchReceipt) authorized = true;
          } else if (file.category === 'pod') {
            const matchPod = await app.db.get<{ id: string }>(
              `SELECT id FROM courier_assignments
               WHERE pod_file_id = ? AND order_id = ?`,
              [file.id, order.id]
            );
            if (matchPod) authorized = true;
          }
        }
      }
    }

    if (!authorized) {
      if (!request.auth) {
        throw new AppError(401, ErrorCodes.UNAUTHORIZED, 'Authentication or valid tracking token required');
      }
      throw new AppError(403, ErrorCodes.FORBIDDEN, 'Not authorized to access this file');
    }

    const stream = await app.storage.getObjectStream(file.storage_key);
    const disposition = file.mime_type === 'application/pdf' ? 'attachment' : 'inline';

    reply.header('Content-Type', file.mime_type);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Security-Policy', "default-src 'none'");
    reply.header(
      'Content-Disposition',
      `${disposition}; filename="${file.original_filename.replace(/"/g, '')}"`
    );

    return reply.send(stream);
  });
}
