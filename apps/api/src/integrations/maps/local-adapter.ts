import { computeHaversineKm, normalizeGeoName } from './haversine.js';
import type {
  Coordinates,
  GeocodeInput,
  GeocodeResult,
  MapsGeocodingAdapter,
  ReverseGeocodeResult,
} from './types.js';

interface KnownLocation {
  governorate: string;
  district: string;
  area: string;
  latitude: number;
  longitude: number;
}

const BUILTIN_LOCATIONS: KnownLocation[] = [
  { governorate: 'Sanaa', district: 'Al-Sabeen', area: 'Hadda', latitude: 15.3352, longitude: 44.191 },
  { governorate: 'Sanaa', district: 'Al-Wahdah', area: 'Al-Zubairi', latitude: 15.3547, longitude: 44.2066 },
  { governorate: 'Sanaa', district: 'Main', area: 'Al-Sitta', latitude: 15.3742, longitude: 44.1785 },
  { governorate: 'Sanaa', district: 'Shuaub', area: 'Al-Hasaba', latitude: 15.3881, longitude: 44.2122 },
  { governorate: 'Aden', district: 'Crater', area: 'Al-Mualla', latitude: 12.7855, longitude: 45.0187 },
  { governorate: 'Aden', district: 'Khormaksar', area: 'Khormaksar', latitude: 12.8167, longitude: 45.0333 },
  { governorate: 'Aden', district: 'Al-Mansoura', area: 'Al-Mansoura', latitude: 12.8597, longitude: 44.9794 },
  { governorate: 'Aden', district: 'Sheikh Othman', area: 'Sheikh Othman', latitude: 12.8783, longitude: 44.9852 },
  { governorate: 'Taiz', district: 'Al-Qahirah', area: 'Jamal Street', latitude: 13.5795, longitude: 44.0209 },
  { governorate: 'Hadhramaut', district: 'Al-Mukalla', area: 'Al-Mukalla', latitude: 14.5425, longitude: 49.1242 },
];

export class LocalMapsGeocodingAdapter implements MapsGeocodingAdapter {
  public readonly providerName: string;

  constructor(providerName = 'builtin') {
    this.providerName = providerName;
  }

  public computeDistanceKm(origin: Coordinates, destination: Coordinates): number {
    return computeHaversineKm(origin, destination);
  }

  public async geocodeAddress(input: GeocodeInput): Promise<GeocodeResult | null> {
    const gov = normalizeGeoName(input.governorate);
    const dist = normalizeGeoName(input.district);
    const area = normalizeGeoName(input.area);
    const free = normalizeGeoName(input.freeText);

    let best: KnownLocation | null = null;
    let confidence: GeocodeResult['confidence'] = 'fallback';

    for (const loc of BUILTIN_LOCATIONS) {
      const lGov = normalizeGeoName(loc.governorate);
      const lDist = normalizeGeoName(loc.district);
      const lArea = normalizeGeoName(loc.area);

      if (gov && dist && area && lGov === gov && lDist === dist && lArea === area) {
        best = loc;
        confidence = 'exact';
        break;
      }
      if (gov && dist && lGov === gov && lDist === dist && !best) {
        best = loc;
        confidence = 'district';
      } else if (gov && lGov === gov && !best) {
        best = loc;
        confidence = 'governorate';
      } else if (free && (free.includes(lArea) || free.includes(lDist) || free.includes(lGov)) && !best) {
        best = loc;
        confidence = 'district';
      }
    }

    if (!best) return null;

    return {
      latitude: best.latitude,
      longitude: best.longitude,
      confidence,
      provider: this.providerName,
      formattedAddress: [best.area, best.district, best.governorate].filter(Boolean).join(', '),
    };
  }

  public async reverseGeocode(
    latitude: number,
    longitude: number
  ): Promise<ReverseGeocodeResult | null> {
    let closest: KnownLocation | null = null;
    let minKm = Infinity;

    for (const loc of BUILTIN_LOCATIONS) {
      const km = computeHaversineKm(
        { latitude, longitude },
        { latitude: loc.latitude, longitude: loc.longitude }
      );
      if (km < minKm) {
        minKm = km;
        closest = loc;
      }
    }

    if (!closest || minKm > 100) {
      return null;
    }

    return {
      governorate: closest.governorate,
      district: closest.district,
      area: closest.area,
      formattedAddress: `${closest.area}, ${closest.district}, ${closest.governorate}`,
      provider: this.providerName,
    };
  }
}
