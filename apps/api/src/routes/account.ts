import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  AppError,
  ErrorCodes,
  customerAddressCreateSchema,
  customerAddressUpdateSchema,
  nowIso,
  type CustomerAddressDTO,
} from '@ecommerce/shared';
import { assertAuthenticated } from '../security/rbac.js';

interface AddressRow {
  id: string;
  user_id: string;
  label: string;
  governorate: string;
  district: string;
  area: string;
  street: string;
  building: string | null;
  notes: string | null;
  latitude: number | null;
  longitude: number | null;
  pin_source: 'gps' | 'manual' | 'none';
  is_default: number | boolean;
  created_at: string;
  updated_at: string;
}

function toDto(row: AddressRow): CustomerAddressDTO {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    governorate: row.governorate,
    district: row.district,
    area: row.area,
    street: row.street,
    building: row.building,
    notes: row.notes,
    latitude: row.latitude,
    longitude: row.longitude,
    pinSource: row.pin_source,
    isDefault: Boolean(row.is_default),
    createdAt:
      typeof row.created_at === 'string'
        ? row.created_at
        : new Date(row.created_at).toISOString(),
    updatedAt:
      typeof row.updated_at === 'string'
        ? row.updated_at
        : new Date(row.updated_at).toISOString(),
  };
}

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/account/addresses', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const rows = await app.db.query<AddressRow>(
      `SELECT * FROM customer_addresses
       WHERE user_id = ?
       ORDER BY is_default DESC, created_at DESC`,
      [auth.user.id]
    );
    return reply.status(200).send({ addresses: rows.map(toDto) });
  });

  app.post('/api/v1/account/addresses', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const body = customerAddressCreateSchema.parse(request.body);
    const id = crypto.randomUUID();
    const now = nowIso();

    const row = await app.db.transaction(async (tx) => {
      if (body.isDefault) {
        await tx.run(
          'UPDATE customer_addresses SET is_default = ?, updated_at = ? WHERE user_id = ?',
          [false, now, auth.user.id]
        );
      }

      await tx.run(
        `INSERT INTO customer_addresses (
          id, user_id, label, governorate, district, area, street,
          building, notes, latitude, longitude, pin_source, is_default,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          auth.user.id,
          body.label,
          body.governorate,
          body.district,
          body.area,
          body.street,
          body.building ?? null,
          body.notes ?? null,
          body.latitude ?? null,
          body.longitude ?? null,
          body.pinSource,
          body.isDefault,
          now,
          now,
        ]
      );

      return tx.get<AddressRow>('SELECT * FROM customer_addresses WHERE id = ?', [id]);
    });

    return reply.status(201).send({ address: toDto(row!) });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/account/addresses/:id', async (request, reply) => {
    const auth = assertAuthenticated(request.auth);
    const body = customerAddressUpdateSchema.parse(request.body);
    const existing = await app.db.get<AddressRow>(
      'SELECT * FROM customer_addresses WHERE id = ? AND user_id = ?',
      [request.params.id, auth.user.id]
    );
    if (!existing) {
      throw new AppError(404, ErrorCodes.NOT_FOUND, 'Address not found');
    }

    const now = nowIso();
    const updated = await app.db.transaction(async (tx) => {
      if (body.isDefault) {
        await tx.run(
          'UPDATE customer_addresses SET is_default = ?, updated_at = ? WHERE user_id = ?',
          [false, now, auth.user.id]
        );
      }

      await tx.run(
        `UPDATE customer_addresses SET
          label = ?, governorate = ?, district = ?, area = ?, street = ?,
          building = ?, notes = ?, latitude = ?, longitude = ?,
          pin_source = ?, is_default = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [
          body.label ?? existing.label,
          body.governorate ?? existing.governorate,
          body.district ?? existing.district,
          body.area ?? existing.area,
          body.street ?? existing.street,
          body.building !== undefined ? body.building : existing.building,
          body.notes !== undefined ? body.notes : existing.notes,
          body.latitude !== undefined ? body.latitude : existing.latitude,
          body.longitude !== undefined ? body.longitude : existing.longitude,
          body.pinSource ?? existing.pin_source,
          body.isDefault !== undefined ? body.isDefault : Boolean(existing.is_default),
          now,
          existing.id,
          auth.user.id,
        ]
      );

      return tx.get<AddressRow>('SELECT * FROM customer_addresses WHERE id = ?', [existing.id]);
    });

    return reply.status(200).send({ address: toDto(updated!) });
  });

  app.delete<{ Params: { id: string } }>(
    '/api/v1/account/addresses/:id',
    async (request, reply) => {
      const auth = assertAuthenticated(request.auth);
      const res = await app.db.run(
        'DELETE FROM customer_addresses WHERE id = ? AND user_id = ?',
        [request.params.id, auth.user.id]
      );
      if (res.changes === 0) {
        throw new AppError(404, ErrorCodes.NOT_FOUND, 'Address not found');
      }
      return reply.status(200).send({ ok: true });
    }
  );
}
