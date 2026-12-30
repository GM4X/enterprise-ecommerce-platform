import type { AppConfig } from '../../config/env.js';
import { LocalMapsGeocodingAdapter } from './local-adapter.js';
import type { MapsGeocodingAdapter } from './types.js';

export * from './types.js';
export * from './haversine.js';
export * from './local-adapter.js';

export function createMapsAdapter(config?: Pick<AppConfig, 'mapsProvider'>): MapsGeocodingAdapter {
  const provider = config?.mapsProvider || 'builtin';
  return new LocalMapsGeocodingAdapter(provider);
}
