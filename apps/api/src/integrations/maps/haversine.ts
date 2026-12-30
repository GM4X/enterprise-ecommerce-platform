import { normalizeText } from '@ecommerce/shared';
import type { Coordinates } from './types.js';

const EARTH_RADIUS_KM = 6371.0088;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes exact great-circle distance in kilometers between two WGS84 points.
 */
export function computeHaversineKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Math.round(EARTH_RADIUS_KM * c * 1000) / 1000;
}

/**
 * Ray-casting point-in-ring check. Ring coordinates are GeoJSON [lng, lat] pairs.
 */
function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]?.[0];
    const yi = ring[i]?.[1];
    const xj = ring[j]?.[0];
    const yj = ring[j]?.[1];
    if (
      typeof xi !== 'number' ||
      typeof yi !== 'number' ||
      typeof xj !== 'number' ||
      typeof yj !== 'number'
    ) {
      continue;
    }
    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi === 0 ? 1e-12 : yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygonRings(lng: number, lat: number, rings: number[][][]): boolean {
  if (!rings.length || !pointInRing(lng, lat, rings[0]!)) {
    return false;
  }
  // Subtract holes if present
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lng, lat, rings[i]!)) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether a point falls inside a GeoJSON Polygon, MultiPolygon, or Feature wrapping one.
 */
export function isPointInGeoJsonPolygon(
  point: Coordinates,
  polygonGeoJson: string | Record<string, unknown> | null | undefined
): boolean {
  if (!polygonGeoJson) return false;
  let parsed: Record<string, unknown>;
  if (typeof polygonGeoJson === 'string') {
    try {
      parsed = JSON.parse(polygonGeoJson) as Record<string, unknown>;
    } catch {
      return false;
    }
  } else {
    parsed = polygonGeoJson;
  }

  const geometry =
    parsed.type === 'Feature' && parsed.geometry && typeof parsed.geometry === 'object'
      ? (parsed.geometry as Record<string, unknown>)
      : parsed;

  if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
    return pointInPolygonRings(
      point.longitude,
      point.latitude,
      geometry.coordinates as number[][][]
    );
  }

  if (geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates)) {
    for (const poly of geometry.coordinates as number[][][][]) {
      if (pointInPolygonRings(point.longitude, point.latitude, poly)) {
        return true;
      }
    }
  }

  return false;
}

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670]/g;

export function normalizeGeoName(value: string | null | undefined): string {
  if (!value) return '';
  return normalizeText(
    value
      .replace(ARABIC_DIACRITICS_REGEX, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/['’`-]/g, ' ')
  );
}
