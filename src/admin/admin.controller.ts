import { Controller, Get, Req, UseGuards, ForbiddenException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PrismaService } from '../prisma/prisma.service';

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? 'admin@kataleko.ug')
  .split(',')
  .map((s) => s.trim().toLowerCase());

const SELLER_SHARE = 0.9;

@Controller('admin')
@UseGuards(AuthGuard('jwt'))
export class AdminController {
  constructor(private prisma: PrismaService) {}

  @Get('overview')
  async overview(@Req() req: any) {
    const u = req.user ?? {};
    const email = String(u.email ?? u.payload?.email ?? u.user?.email ?? '').toLowerCase();
    if (!email) {
      throw new ForbiddenException('Token user has no email. Keys: ' + Object.keys(u).join(','));
    }
    if (!ADMIN_EMAILS.includes(email)) {
      throw new ForbiddenException('Owner access only');
    }

    const [orders, products, users] = await Promise.all([
      this.prisma.order.findMany({
        include: {
          product: { select: { title: true, category: true } },
          buyer: { select: { name: true } },
          seller: { select: { name: true } },
          driver: { select: { name: true } },
        },
      }),
      this.prisma.product.findMany(),
      this.prisma.user.findMany({ select: { id: true, role: true } }),
    ]);

    const now = Date.now();
    const delivered = orders.filter((o) => o.status === 'DELIVERED');
    const gmv = delivered.reduce((s, o) => s + o.amount, 0);

    // No-ride-no-fare: delivery economics count ONLY orders a driver actually rode.
    const ridden = delivered.filter((o) => o.driverId);
    const deliveryGmv = ridden.reduce((s, o) => s + (o.deliveryFee ?? 0), 0);
    const salesCommission = delivered.reduce((s, o) => s + (o.amount - Math.round(o.amount * SELLER_SHARE)), 0);
    const deliveryCommission = ridden.reduce((s, o) => s + Math.round((o.deliveryFee ?? 0) - (o.driverEarnings ?? 0)), 0);
    const driverPayouts = ridden.reduce((s, o) => s + Math.round(o.driverEarnings ?? 0), 0);
    const platformRevenue = salesCommission + deliveryCommission;
    const commission = platformRevenue;

    const statusCounts: Record<string, number> = {};
    for (const o of orders) statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;

    const usersByRole: Record<string, number> = {};
    for (const u2 of users) usersByRole[u2.role] = (usersByRole[u2.role] ?? 0) + 1;

    const days: { day: string; total: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now - i * 86400000).toISOString().slice(0, 10);
      days.push({ day: d, total: 0 });
    }
    for (const o of delivered) {
      if (!o.deliveredAt) continue;
      const key = o.deliveredAt.toISOString().slice(0, 10);
      const slot = days.find((d) => d.day === key);
      if (slot) slot.total += o.amount;
    }

    const categories = ['crops', 'livestock', 'tools', 'inputs'];
    const rotByCategory = categories.map((category) => {
      const list = products.filter((p) => p.category === category);
      const rotted = list.filter(
        (p) => p.isPerishable && p.expiresAt && p.expiresAt.getTime() <= now,
      ).length;
      return {
        category,
        total: list.length,
        rotted,
        rate: list.length ? Math.round((rotted / list.length) * 100) : 0,
      };
    });

    const driverMap = new Map<string, { name: string; deliveries: number; hours: number; payouts: number }>();
    for (const o of ridden) {
      if (!o.driver || !o.deliveredAt) continue;
      const entry = driverMap.get(o.driverId as string) ?? { name: o.driver.name, deliveries: 0, hours: 0, payouts: 0 };
      entry.deliveries += 1;
      const start = (o as any).assignedAt ?? o.createdAt;
      entry.hours += (o.deliveredAt.getTime() - new Date(start).getTime()) / 3600000;
      entry.payouts += Math.round(o.driverEarnings ?? 0);
      driverMap.set(o.driverId as string, entry);
    }
    const driverLeague = [...driverMap.values()]
      .map((d) => ({
        name: d.name,
        deliveries: d.deliveries,
        avgHours: Math.round((d.hours / d.deliveries) * 10) / 10,
        payouts: d.payouts,
      }))
      .sort((a, b) => b.deliveries - a.deliveries);

    const recent = [...orders]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 8)
      .map((o) => ({
        id: o.id,
        title: o.product.title,
        buyer: o.buyer.name,
        seller: o.seller.name,
        amount: o.amount,
        status: o.status,
        at: o.createdAt.toISOString(),
      }));

    return {
      gmv,
      commission,
      deliveryGmv,
      salesCommission,
      deliveryCommission,
      driverPayouts,
      platformRevenue,
      orderCount: orders.length,
      statusCounts,
      usersByRole,
      gmvSeries: days,
      rotByCategory,
      driverLeague,
      recent,
    };
  }
}