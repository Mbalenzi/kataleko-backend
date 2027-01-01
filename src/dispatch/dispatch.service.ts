import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const OFFER_TTL_SECONDS = Number(process.env.OFFER_TTL_SECONDS ?? 60);

@Injectable()
export class DispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DispatchService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    this.sweepTimer = setInterval(() => {
      this.sweep().catch(() => {});
    }, 15000);
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  private haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
    const R = 6371;
    const dLat = ((bLat - aLat) * Math.PI) / 180;
    const dLng = ((bLng - aLng) * Math.PI) / 180;
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  private driverPos(d: any): { lat: number; lng: number } | null {
    if (d.lastLat != null && d.lastLng != null) return { lat: d.lastLat, lng: d.lastLng };
    if (d.homeLat != null && d.homeLng != null) return { lat: d.homeLat, lng: d.homeLng };
    return null;
  }

  // Expires timed-out offers and cascades each one to the next nearest driver.
  async sweep(): Promise<number> {
    const now = new Date();
    const expired = await this.prisma.dispatchOffer.findMany({
      where: { status: 'PENDING', expiresAt: { lt: now } },
    });
    for (const off of expired) {
      await this.prisma.dispatchOffer.update({
        where: { id: off.id },
        data: { status: 'EXPIRED', respondedAt: now },
      });
      await this.cascade(off.orderId);
    }
    if (expired.length) this.logger.log(`Swept ${expired.length} expired offer(s)`);
    return expired.length;
  }

  private async pickupOf(order: any) {
    if (order.pickupLat != null && order.pickupLng != null) {
      return { lat: order.pickupLat, lng: order.pickupLng };
    }
    const seller = await this.prisma.user.findUnique({
      where: { id: order.sellerId },
      select: { homeLat: true, homeLng: true },
    });
    return { lat: seller?.homeLat ?? 0.35, lng: seller?.homeLng ?? 32.75 };
  }

  // Nearest-first queue: live GPS position, else home pin, else last in line.
  private async eligibleDrivers(order: any, pickup: { lat: number; lng: number }) {
    const offered = await this.prisma.dispatchOffer.findMany({
      where: { orderId: order.id },
      select: { driverId: true },
    });
    const blocked = offered.map((o) => o.driverId);
    const drivers = await this.prisma.user.findMany({
      where: {
        role: 'driver',
        acceptingJobs: true,
        ...(blocked.length ? { id: { notIn: blocked } } : {}),
      },
    });
    return drivers
      .map((d) => {
        const pos = this.driverPos(d);
        const distanceKm = pos
          ? Math.round(this.haversineKm(pos.lat, pos.lng, pickup.lat, pickup.lng) * 10) / 10
          : 99999;
        return { driver: d, distanceKm };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }

  private async makeOffer(order: any, driver: any, distanceKm: number) {
    return this.prisma.dispatchOffer.create({
      data: {
        orderId: order.id,
        driverId: driver.id,
        distanceKm,
        earnings: Math.round(order.driverEarnings ?? 0),
        expiresAt: new Date(Date.now() + OFFER_TTL_SECONDS * 1000),
      },
      include: { driver: { select: { id: true, name: true } } },
    });
  }

  // After a reject/expiry: ring the next nearest driver who hasn't been offered yet.
  private async cascade(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.status !== 'IN_ESCROW' || order.driverId) return null;
    const pending = await this.prisma.dispatchOffer.count({
      where: { orderId, status: 'PENDING' },
    });
    if (pending > 0) return null;
    const pickup = await this.pickupOf(order);
    const queue = await this.eligibleDrivers(order, pickup);
    if (queue.length === 0) return null;
    return this.makeOffer(order, queue[0].driver, queue[0].distanceKm);
  }

  async requestDispatch(orderId: string, userId: string) {
    await this.sweep();
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.sellerId !== userId) throw new ForbiddenException('Only the seller can request dispatch');
    if (order.status !== 'IN_ESCROW') throw new BadRequestException('Order must be IN_ESCROW before dispatch');
    if (order.driverId) throw new BadRequestException('Order already has a driver');
    const pending = await this.prisma.dispatchOffer.findFirst({ where: { orderId, status: 'PENDING' } });
    if (pending) throw new BadRequestException('Dispatch already offering — wait for the driver or the timeout');

    const pickup = await this.pickupOf(order);
    const queue = await this.eligibleDrivers(order, pickup);
    if (queue.length === 0) {
      throw new BadRequestException('No drivers online for dispatch right now — retry shortly or assign manually');
    }
    const offer = await this.makeOffer(order, queue[0].driver, queue[0].distanceKm);
    await this.prisma.order.update({ where: { id: orderId }, data: { dispatchRequestedAt: new Date() } });
    return { state: 'OFFERING', queueSize: queue.length, offer: this.pubOffer(offer) };
  }

  async myOffers(driverId: string) {
    await this.sweep();
    const offers = await this.prisma.dispatchOffer.findMany({
      where: { driverId, status: 'PENDING' },
      include: { order: { include: { product: { select: { title: true } } } } },
      orderBy: { expiresAt: 'asc' },
    });
    return { offers: offers.map((o) => this.pubOffer(o)) };
  }

  async respond(offerId: string, driverId: string, accept: boolean) {
    await this.sweep();
    const offer = await this.prisma.dispatchOffer.findUnique({
      where: { id: offerId },
      include: { order: true },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.driverId !== driverId) throw new ForbiddenException('This offer is not addressed to you');
    if (offer.status !== 'PENDING') throw new BadRequestException(`Offer already ${offer.status.toLowerCase()}`);

    const now = new Date();
    if (offer.expiresAt.getTime() < now.getTime()) {
      await this.prisma.dispatchOffer.update({
        where: { id: offerId },
        data: { status: 'EXPIRED', respondedAt: now },
      });
      const next = await this.cascade(offer.orderId);
      throw new BadRequestException(
        next ? 'Offer expired — it rang the next nearest driver.' : 'Offer expired — no drivers left in the queue.',
      );
    }

    if (accept) {
      const order = offer.order;
      if (order.status !== 'IN_ESCROW' || order.driverId) {
        throw new BadRequestException('Order is no longer awaiting a driver');
      }
      const [updated] = await this.prisma.$transaction([
        this.prisma.dispatchOffer.update({
          where: { id: offerId },
          data: { status: 'ACCEPTED', respondedAt: now },
        }),
        this.prisma.dispatchOffer.updateMany({
          where: { orderId: order.id, status: 'PENDING', id: { not: offerId } },
          data: { status: 'EXPIRED', respondedAt: now },
        }),
        this.prisma.order.update({
          where: { id: order.id },
          data: { driverId, status: 'IN_TRANSIT', assignedAt: now },
        }),
      ]);
      return { state: 'ASSIGNED', order: updated };
    }

    await this.prisma.dispatchOffer.update({
      where: { id: offerId },
      data: { status: 'REJECTED', respondedAt: now },
    });
    const next = await this.cascade(offer.orderId);
    return { state: next ? 'OFFERING' : 'EXHAUSTED', nextOffer: next ? this.pubOffer(next) : null };
  }

  async status(orderId: string) {
    await this.sweep();
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { driver: { select: { name: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    const offers = await this.prisma.dispatchOffer.findMany({
      where: { orderId },
      include: { driver: { select: { name: true } } },
      orderBy: { offeredAt: 'asc' },
    });
    let state: string;
    if (order.driverId) state = 'ASSIGNED';
    else if (offers.some((o) => o.status === 'PENDING')) state = 'OFFERING';
    else if (order.dispatchRequestedAt) state = 'EXHAUSTED';
    else state = 'IDLE';
    return {
      orderId,
      state,
      driverName: order.driver?.name ?? null,
      offers: offers.map((o) => this.pubOffer(o)),
    };
  }

  private pubOffer(o: any) {
    const src = o.order;
    return {
      id: o.id,
      orderId: o.orderId,
      driverName: o.driver?.name ?? null,
      status: o.status,
      distanceKm: o.distanceKm,
      earnings: o.earnings,
      offeredAt: o.offeredAt,
      expiresAt: o.expiresAt,
      respondedAt: o.respondedAt,
      productTitle: src?.product?.title ?? null,
      deliveryFee: src?.deliveryFee ?? null,
      vehicleType: src?.vehicleType ?? null,
      pickup: src?.pickupLat != null ? { lat: src.pickupLat, lng: src.pickupLng } : null,
      dropoff: src?.dropoffLat != null ? { lat: src.dropoffLat, lng: src.dropoffLng } : null,
    };
  }
}