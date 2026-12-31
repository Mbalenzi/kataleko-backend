import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  VEHICLES,
  VehicleSpec,
  ROAD_DETOUR,
  VOLUMETRIC_DIVISOR,
  DELIVERY_COMMISSION,
  DEFAULT_ORIGIN,
} from './vehicles';

export type Urgency = 'ECONOMY' | 'STANDARD' | 'EXPRESS';

const URGENCY_MULT: Record<Urgency, number> = { ECONOMY: 0.7, STANDARD: 1, EXPRESS: 1.5 };

export interface QuoteFactors {
  urgencyMult: number;
  fuelMult: number;
  weatherMult: number;
}

export interface QuoteLine {
  vehicle: string;
  label: string;
  emoji: string;
  note: string;
  fits: boolean;
  maxKg: number;
  roadKm: number;
  billableKg: number;
  baseFee: number;
  distanceFee: number;
  weightFee: number;
  urgencyMult: number;
  fuelMult: number;
  weatherMult: number;
  total: number;
  driverEarnings: number;
  platformFee: number;
  etaMinutes: number;
}

interface Dims {
  weightKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}

@Injectable()
export class PricingService {
  constructor(private prisma: PrismaService) {}

  haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
    const R = 6371;
    const dLat = ((bLat - aLat) * Math.PI) / 180;
    const dLng = ((bLng - aLng) * Math.PI) / 180;
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  private factors(urgency: Urgency, roadKm: number): QuoteFactors {
    const fuelBase = Number(process.env.FUEL_BASE_UGX ?? 5900);
    const fuelNow = Number(process.env.FUEL_PRICE_UGX ?? 5900);
    const fuelMult = fuelBase > 0 ? Math.min(1.6, Math.max(0.8, fuelNow / fuelBase)) : 1;
    const month = new Date().getMonth() + 1;
    const rainy = [3, 4, 5, 9, 10, 11].includes(month); // Uganda's two rainy seasons
    const rural = roadKm > 40;
    const weatherMult = process.env.WEATHER_MULT ? Number(process.env.WEATHER_MULT) : rainy && rural ? 1.15 : 1;
    return {
      urgencyMult: URGENCY_MULT[urgency],
      fuelMult: Math.round(fuelMult * 100) / 100,
      weatherMult,
    };
  }

  billableKg(p: Dims): number {
    const actual = p.weightKg ?? 1;
    const vol =
      p.lengthCm && p.widthCm && p.heightCm
        ? (p.lengthCm * p.widthCm * p.heightCm) / VOLUMETRIC_DIVISOR
        : 0;
    return Math.max(actual, vol);
  }

  quoteLine(spec: VehicleSpec, roadKm: number, kg: number, f: QuoteFactors): QuoteLine {
    const distanceFee = Math.max(0, roadKm - spec.includedKm) * spec.perKm;
    const weightFee = Math.max(0, kg - spec.includedKg) * spec.perKg;
    const raw = (spec.minFee + distanceFee + weightFee) * f.urgencyMult * f.fuelMult * f.weatherMult;
    const total = Math.round(raw / 50) * 50; // nearest 50 UGX — boda riders don't carry coins
    const platformFee = Math.round(total * DELIVERY_COMMISSION);
    const driverEarnings = total - platformFee;
    const etaMinutes = Math.round((roadKm / spec.speedKmh) * 60 + spec.handlingMin);
    return {
      vehicle: spec.id,
      label: spec.label,
      emoji: spec.emoji,
      note: spec.note,
      fits: kg <= spec.maxKg,
      maxKg: spec.maxKg,
      roadKm: Math.round(roadKm * 10) / 10,
      billableKg: Math.round(kg * 10) / 10,
      baseFee: spec.minFee,
      distanceFee: Math.round(distanceFee),
      weightFee: Math.round(weightFee),
      urgencyMult: f.urgencyMult,
      fuelMult: f.fuelMult,
      weatherMult: f.weatherMult,
      total,
      driverEarnings,
      platformFee,
      etaMinutes,
    };
  }

  async quoteForProduct(productId: string, dropoff: { lat: number; lng: number }, urgency: Urgency) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { seller: true },
    });
    if (!product) throw new NotFoundException('Product not found');
    const pickup = {
      lat: product.seller.homeLat ?? DEFAULT_ORIGIN.lat,
      lng: product.seller.homeLng ?? DEFAULT_ORIGIN.lng,
    };
    const roadKm = this.haversineKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng) * ROAD_DETOUR;
    const kg = this.billableKg(product);
    const f = this.factors(urgency, roadKm);
    const quotes = VEHICLES.map((v) => this.quoteLine(v, roadKm, kg, f)).sort((a, b) => a.total - b.total);
    return {
      pickup,
      dropoff,
      roadKm: Math.round(roadKm * 10) / 10,
      billableKg: Math.round(kg * 10) / 10,
      factors: f,
      quotes,
    };
  }

  // 🚨 SERVER-SIDE TRUTH: checkout re-prices here; the client's displayed quote is informational only.
  async priceSelection(
    productId: string,
    vehicleType: string,
    urgency: Urgency,
    dropoff: { lat: number; lng: number },
  ) {
    const q = await this.quoteForProduct(productId, dropoff, urgency);
    const line = q.quotes.find((x) => x.vehicle === vehicleType);
    if (!line) throw new BadRequestException('Unknown vehicle type');
    if (!line.fits) {
      throw new BadRequestException(
        `${line.label} carries max ${line.maxKg.toLocaleString()} kg — this load is ${line.billableKg.toLocaleString()} kg. Choose a bigger vehicle.`,
      );
    }
    return { line, pickup: q.pickup };
  }
}