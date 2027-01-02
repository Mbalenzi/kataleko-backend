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
const COOLDOWN_SECONDS = Number(process.env.DISPATCH_COOLDOWN_SECONDS ?? 90);
const RATING_HANDICAP_KM = 2;
const NEUTRAL_RATING = 4.0;
const PICKUP_RADIUS_KM = 0.2;
const ARRIVAL_RADIUS_KM = 0.15;

@Injectable()
export class DispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DispatchService.name);
  private sweepTimer?: NodeJS.Timeout;
  private readonly locks = new Set<string>();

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

  private effRating(d: any): number {
    return d.ratingCount > 0 ? d.ratingAvg : NEUTRAL_RATING;
  }

  async sweep(): Promise<number> {
    const now = new Date();
    const pend = await this.prisma.dispatchOffer.findMany({
      where: { status: 'PENDING' },
      include: { order: { select: { id: true, status: true, driverId: true } } },
      orderBy: { offeredAt: 'desc' },
    });

    const kill: string[] = [];
    const seenOrder = new Set<string>();
    for (const off of pend) {
      const staleOrder = off.order.status !== 'IN_ESCROW' || !!off.order.driverId;
      const timedOut = off.expiresAt.getTime() < now.getTime();
      const duplicate = seenOrder.has(off.orderId);
      if (!timedOut) seenOrder.add(off.orderId);
      if (staleOrder || timedOut || duplicate) kill.push(off.id);
    }
    if (kill.length) {
      await this.prisma.dispatchOffer.updateMany({
        where: { id: { in: kill } },
        data: { status: 'EXPIRED', respondedAt: now },
      });
    }

    const waiting = await this.prisma.order.findMany({
      where: { status: 'IN_ESCROW', driverId: null },
      select: { id: true },
    });
    for (const w of waiting) {
      await this.startChain(w.id);
    }
    if (kill.length) this.logger.log(`Swept ${kill.length} dead/duplicate offer(s)`);
    return kill.length;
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

  private async rankedDrivers(order: any, pickup: { lat: number; lng: number }, excludeIds: string[]) {
    const drivers = await this.prisma.user.findMany({
      where: {
        role: 'driver',
        acceptingJobs: true,
        ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
      },
    });
    return drivers
      .map((d) => {
        const pos = this.driverPos(d);
        const distanceKm = pos
          ? Math.round(this.haversineKm(pos.lat, pos.lng, pickup.lat, pickup.lng) * 10) / 10
          : 99999;
        const rating = Math.round(this.effRating(d) * 100) / 100;
        const scoreKm = Math.round((distanceKm + (5 - rating) * RATING_HANDICAP_KM) * 10) / 10;
        return { driver: d, distanceKm, rating, scoreKm };
      })
      .sort((a, b) => a.scoreKm - b.scoreKm);
  }

  private async makeOffer(order: any, q: { driver: any; distanceKm: number; scoreKm: number }) {
    return this.prisma.dispatchOffer.create({
      data: {
        orderId: order.id,
        driverId: q.driver.id,
        distanceKm: q.distanceKm,
        scoreKm: q.scoreKm,
        earnings: Math.round(order.driverEarnings ?? 0),
        expiresAt: new Date(Date.now() + OFFER_TTL_SECONDS * 1000),
      },
      include: { driver: { select: { id: true, name: true, ratingAvg: true, ratingCount: true } } },
    });
  }

  async startChain(orderId: string, force = false) {
    if (this.locks.has(orderId)) return null;
    this.locks.add(orderId);
    try {
      return await this.runChain(orderId, force);
    } finally {
      this.locks.delete(orderId);
    }
  }

  private async runChain(orderId: string, force: boolean) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.status !== 'IN_ESCROW' || order.driverId) return null;
    if ((order.deliveryFee ?? 0) <= 0) return null;

    const pending = await this.prisma.dispatchOffer.count({ where: { orderId, status: 'PENDING' } });
    if (pending > 0) return null;

    const pickup = await this.pickupOf(order);
    const rejected = await this.prisma.dispatchOffer.findMany({
      where: { orderId, status: 'REJECTED' },
      select: { driverId: true },
    });
    const declinedIds = force ? [] : rejected.map((r) => r.driverId);

    const roundStart = order.dispatchRequestedAt ?? new Date(0);
    const roundOffers = await this.prisma.dispatchOffer.findMany({
      where: { orderId, offeredAt: { gte: roundStart } },
      select: { driverId: true },
    });
    const roundIds = roundOffers.map((o) => o.driverId);

    let queue = await this.rankedDrivers(order, pickup, [...new Set([...declinedIds, ...roundIds])]);

    if (queue.length === 0) {
      const fresh = await this.rankedDrivers(order, pickup, declinedIds);
      if (fresh.length === 0) return null;
      const last = await this.prisma.dispatchOffer.findFirst({
        where: { orderId },
        orderBy: { offeredAt: 'desc' },
        select: { offeredAt: true },
      });
      const lastAt = last?.offeredAt ?? roundStart;
      const cooled = Date.now() - lastAt.getTime() >= COOLDOWN_SECONDS * 1000;
      if (!force && !cooled) return null;
      await this.prisma.order.update({ where: { id: orderId }, data: { dispatchRequestedAt: new Date() } });
      queue = fresh;
    }

    const offer = await this.makeOffer(order, queue[0]);
    if (!order.dispatchRequestedAt) {
      await this.prisma.order.update({ where: { id: orderId }, data: { dispatchRequestedAt: new Date() } });
    }
    return offer;
  }

  async requestDispatch(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.sellerId !== userId) throw new ForbiddenException('Only the seller can retry dispatch');
    if (order.status !== 'IN_ESCROW') throw new BadRequestException('Order must be IN_ESCROW before dispatch');
    if (order.driverId) throw new BadRequestException('Order already has a driver');
    if ((order.deliveryFee ?? 0) <= 0) {
      throw new BadRequestException('Legacy order without a priced delivery — assign a driver manually from Orders');
    }

    await this.sweep();
    const pending = await this.prisma.dispatchOffer.count({ where: { orderId, status: 'PENDING' } });
    if (pending > 0) throw new BadRequestException('Chain already ringing — wait for the driver or the timeout');

    const offer = await this.startChain(orderId, true);
    if (!offer) throw new BadRequestException('No drivers online right now — retry shortly');
    return { state: 'OFFERING', offer: this.pubOffer(offer) };
  }

  async myOffers(driverId: string) {
    await this.sweep();
    const [offers, history] = await Promise.all([
      this.prisma.dispatchOffer.findMany({
        where: {
          driverId,
          status: 'PENDING',
          order: { status: 'IN_ESCROW', driverId: null }, // 🔒 never ring a job someone already owns
        },
        include: { order: { include: { product: { select: { title: true } } } } },
        orderBy: { expiresAt: 'asc' },
      }),
      this.prisma.dispatchOffer.findMany({
        where: { driverId, status: { in: ['ACCEPTED', 'REJECTED', 'EXPIRED'] } },
        include: { order: { include: { product: { select: { title: true } } } } },
        orderBy: { offeredAt: 'desc' },
        take: 20,
      }),
    ]);
    const seen = new Set<string>();
    const deduped = offers.filter((o) => {
      if (seen.has(o.orderId)) return false;
      seen.add(o.orderId);
      return true;
    });
    return { offers: deduped.map((o) => this.pubOffer(o)), history: history.map((o) => this.pubOffer(o)) };
  }

  // 🔒 EXCLUSIVE ACCEPT: one transaction, double-checked — two drivers can never win the same job.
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
      const next = await this.startChain(offer.orderId);
      throw new BadRequestException(
        next ? 'Offer expired — the chain rang the next best driver.' : 'Offer expired — the chain is cooling down before the next round.',
      );
    }

    if (accept) {
      const order = offer.order;
      if (order.status !== 'IN_ESCROW' || order.driverId) {
        throw new BadRequestException('Another driver already took this order');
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
          where: { id: order.id, driverId: null, status: 'IN_ESCROW' }, // conditional write = race-proof
          data: { driverId, status: 'IN_TRANSIT', assignedAt: now },
        }),
      ]);
      if (!updated) throw new BadRequestException('Another driver already took this order');
      return { state: 'ASSIGNED', orderId: order.id };
    }

    await this.prisma.dispatchOffer.update({
      where: { id: offerId },
      data: { status: 'REJECTED', respondedAt: now },
    });
    const next = await this.startChain(offer.orderId);
    return { state: next ? 'OFFERING' : 'COOLDOWN', nextOffer: next ? this.pubOffer(next) : null };
  }

  async rate(orderId: string, userId: string, rating: number) {
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new BadRequestException('Rating must be between 1 and 5 stars');
    }
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== userId) throw new ForbiddenException('Only the buyer can rate this delivery');
    if (order.status !== 'DELIVERED') throw new BadRequestException('Rate after delivery is confirmed');
    if (!order.driverId) throw new BadRequestException('No driver rode this order');
    if (order.driverRated) throw new BadRequestException('You already rated this delivery');

    const driver = await this.prisma.user.findUnique({ where: { id: order.driverId } });
    if (!driver) throw new NotFoundException('Driver not found');
    const count = driver.ratingCount + 1;
    const avg = Math.round(((driver.ratingAvg * driver.ratingCount + rating) / count) * 100) / 100;

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: driver.id },
        data: { ratingAvg: avg, ratingCount: count },
      }),
      this.prisma.order.update({ where: { id: orderId }, data: { driverRated: true } }),
    ]);
    return { driverName: driver.name, ratingAvg: avg, ratingCount: count };
  }

  // 📍 LIVE TRACKING: leg engine + arrival detection + contact sharing, for the three parties only.
  async live(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        product: { select: { title: true } },
        buyer: { select: { id: true, name: true, phone: true } },
        seller: { select: { id: true, name: true, phone: true } },
        driver: { select: { id: true, name: true, phone: true, ratingAvg: true, ratingCount: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== userId && order.sellerId !== userId && order.driverId !== userId) {
      throw new ForbiddenException('Only the buyer, seller or driver of this order can track it');
    }

    const pickup = await this.pickupOf(order);
    const dropoff =
      order.dropoffLat != null && order.dropoffLng != null
        ? { lat: order.dropoffLat, lng: order.dropoffLng }
        : null;
    const driverPos =
      order.currentLat != null && order.currentLng != null
        ? { lat: order.currentLat, lng: order.currentLng }
        : null;

    let leg = 'WAITING';
    let arrived = false;
    let progress = 0;
    let etaMinutes: number | null = null;
    let distToPickup: number | null = null;
    let distToDropoff: number | null = null;

    if (order.driverId && driverPos && dropoff) {
      distToPickup = Math.round(this.haversineKm(driverPos.lat, driverPos.lng, pickup.lat, pickup.lng) * 10) / 10;
      distToDropoff = Math.round(this.haversineKm(driverPos.lat, driverPos.lng, dropoff.lat, dropoff.lng) * 10) / 10;
      const total = Math.max(0.1, this.haversineKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng));
      arrived = distToDropoff <= ARRIVAL_RADIUS_KM;
      leg = arrived ? 'ARRIVED' : distToPickup <= PICKUP_RADIUS_KM ? 'TO_DROPOFF' : 'TO_PICKUP';
      progress = Math.max(0, Math.min(100, Math.round((1 - distToDropoff / total) * 100)));
      etaMinutes = arrived ? 0 : Math.max(1, Math.ceil(((leg === 'TO_PICKUP' ? distToPickup : distToDropoff) / 30) * 60));
    }

    const contacts: { role: string; name: string; phone: string | null }[] = [];
    if (order.driverId) {
      const drv = { role: 'driver', name: order.driver?.name ?? 'Driver', phone: order.driver?.phone ?? null };
      const byr = { role: 'buyer', name: order.buyer.name, phone: order.buyer.phone ?? null };
      const slr = { role: 'seller', name: order.seller.name, phone: order.seller.phone ?? null };
      if (userId === order.buyerId) contacts.push(drv, slr);
      else if (userId === order.sellerId) contacts.push(drv, byr);
      else contacts.push(byr, slr);
    }

    return {
      orderId: order.id,
      status: order.status,
      productTitle: order.product.title,
      vehicleType: order.vehicleType,
      deliveryFee: order.deliveryFee,
      driverEarnings: order.driverEarnings,
      driverName: order.driver?.name ?? null,
      driverRating: order.driver && order.driver.ratingCount > 0 ? order.driver.ratingAvg : null,
      leg,
      arrived,
      progress,
      etaMinutes,
      distToPickup,
      distToDropoff,
      pickup,
      dropoff,
      driverPos,
      contacts,
    };
  }

  async status(orderId: string) {
    await this.sweep();
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { driver: { select: { name: true, ratingAvg: true, ratingCount: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    const offers = await this.prisma.dispatchOffer.findMany({
      where: { orderId },
      include: { driver: { select: { name: true, ratingAvg: true, ratingCount: true } } },
      orderBy: { offeredAt: 'asc' },
    });

    let state: string;
    if (order.driverId) state = 'ASSIGNED';
    else if ((order.deliveryFee ?? 0) <= 0) state = 'NO_FARE';
    else if (offers.some((o) => o.status === 'PENDING')) state = 'OFFERING';
    else {
      const declinedIds = offers.filter((o) => o.status === 'REJECTED').map((o) => o.driverId);
      const pickup = await this.pickupOf(order);
      const fresh = await this.rankedDrivers(order, pickup, declinedIds);
      state = fresh.length === 0 ? 'EXHAUSTED' : 'COOLDOWN';
    }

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
      driverRating: o.driver?.ratingCount > 0 ? o.driver.ratingAvg : null,
      status: o.status,
      distanceKm: o.distanceKm,
      scoreKm: o.scoreKm,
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