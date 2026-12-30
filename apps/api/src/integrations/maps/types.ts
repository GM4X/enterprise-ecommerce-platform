export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface GeocodeInput {
  governorate?: string;
  district?: string;
  area?: string;
  street?: string;
  freeText?: string;
}

export interface GeocodeResult {
  latitude: number;
  longitude: number;
  confidence: 'exact' | 'district' | 'governorate' | 'fallback';
  provider: string;
  formattedAddress: string;
}

export interface ReverseGeocodeResult {
  governorate: string;
  district: string;
  area: string;
  formattedAddress: string;
  provider: string;
}

export interface MapsGeocodingAdapter {
  readonly providerName: string;
  geocodeAddress(input: GeocodeInput): Promise<GeocodeResult | null>;
  reverseGeocode(latitude: number, longitude: number): Promise<ReverseGeocodeResult | null>;
  computeDistanceKm(origin: Coordinates, destination: Coordinates): number;
}
