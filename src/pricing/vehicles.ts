export interface VehicleSpec {
  id: string;
  label: string;
  emoji: string;
  maxKg: number;
  includedKg: number;
  includedKm: number;
  minFee: number;
  perKm: number;
  perKg: number;
  speedKmh: number;
  handlingMin: number;
  note: string;
}

// 🚨 THE ECONOMY DIALS: every ceiling and rate lives here. One number = one policy decision.
export const VEHICLES: VehicleSpec[] = [
  { id: 'BODABODA', label: 'Bodaboda', emoji: '🏍️', maxKg: 100, includedKg: 20, includedKm: 2, minFee: 3000, perKm: 800, perKg: 150, speedKmh: 30, handlingMin: 15, note: 'Parcels & small produce, beats traffic' },
  { id: 'TRICYCLE', label: 'Cargo tricycle', emoji: '🛺', maxKg: 8000, includedKg: 500, includedKm: 3, minFee: 12000, perKm: 700, perKg: 60, speedKmh: 25, handlingMin: 20, note: 'Sacks & crates, farm-gate loading' },
  { id: 'VAN', label: 'Van', emoji: '🚐', maxKg: 10000, includedKg: 300, includedKm: 5, minFee: 15000, perKm: 1200, perKg: 80, speedKmh: 40, handlingMin: 25, note: 'Fragile & multi-drop urban loads' },
  { id: 'SMALL_TRUCK', label: 'Small truck (1–5t)', emoji: '🚚', maxKg: 15000, includedKg: 1000, includedKm: 5, minFee: 25000, perKm: 1800, perKg: 40, speedKmh: 45, handlingMin: 30, note: 'Bulk produce & livestock crates' },
  { id: 'MEDIUM_TRUCK', label: 'Medium truck (5–10t)', emoji: '🚛', maxKg: 25000, includedKg: 3000, includedKm: 10, minFee: 50000, perKm: 2600, perKg: 25, speedKmh: 40, handlingMin: 40, note: 'Full harvest loads' },
  { id: 'LARGE_TRUCK', label: 'Large truck (10t+)', emoji: '🚜', maxKg: 45000, includedKg: 8000, includedKm: 15, minFee: 100000, perKm: 3800, perKg: 15, speedKmh: 35, handlingMin: 60, note: 'Inter-district wholesale' },
  { id: 'BUS_CARGO', label: 'Bus cargo (boot + roof)', emoji: '🚌', maxKg: 2000, includedKg: 100, includedKm: 20, minFee: 8000, perKm: 500, perKg: 90, speedKmh: 50, handlingMin: 45, note: 'Cheapest intercity — buyer meets bus at stage' },
  { id: 'MATATU_CARGO', label: 'Matatu cargo', emoji: '🚍', maxKg: 3000, includedKg: 150, includedKm: 15, minFee: 10000, perKm: 650, perKg: 70, speedKmh: 45, handlingMin: 35, note: 'Flexible intercity routes' },
];

export const SALE_COMMISSION = 0.1;       // platform cut of product price
export const SELLER_SHARE = 0.9;          // farmer keeps 90%
export const DELIVERY_COMMISSION = 0.12;  // platform cut of delivery fare
export const DRIVER_SHARE = 0.88;         // driver keeps 88% of fare
export const ROAD_DETOUR = 1.3;           // haversine → real road distance
export const VOLUMETRIC_DIVISOR = 5000;   // Amazon rule: L×W×H / 5000
export const DEFAULT_ORIGIN = { lat: 0.35, lng: 32.75 }; // Mukono fallback until sellers set home pins