import { parseHexColor } from './utils/strings';


export interface Brand {
  name: string;
  accent: string;
  embedColor: string;
  positive: string;
  negative: string;
  guideUrl?: string;
}

let current: Brand | null = null;

export function defineBrand(brand: Brand) {
  current = brand;
}

export function brand(): Brand {
  if (!current) throw new Error('Call defineBrand() before using the UI helpers.');
  return current;
}

export const colorNumber = (hex: string) => Number.parseInt((parseHexColor(hex) ?? '#000000').slice(1, 7), 16);

/** The colors every bot shares. Development has its own accent, to tell the two bots apart */
export const brandColors = (development: boolean) =>
  ({ default: development ? '#5779FF' : '#6973FF', positive: '#00FFA8', negative: '#FF3D50', info: '#FDA758' }) as const;
