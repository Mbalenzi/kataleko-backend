import {
  Controller,
  Get,
  Headers,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { PrismaService } from '../prisma/prisma.service';

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? 'admin@kataleko.ug')
  .split(',')
  .map((s) => s.trim().toLowerCase());

@Controller('admin')
export class AdminController {
  constructor(private prisma: PrismaService) {}

  @Get('overview')
  async overview(@Headers('authorization') auth?: string) {
    const token = (auth ?? '').replace(/^Bearer\s+/i, '');
    if (!token) throw new UnauthorizedException('Missing token');
    let payload: any;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET as string);
    } catch {
      throw new UnauthorizedException('Invalid token');
    }
    if (!ADMIN_EMAILS.includes(String(payload.email ?? '').toLowerCase())) {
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
    const commission = Math.round(gmv * 0.15);

    const statusCounts: Record<string, number> = {};
    for (const o of orders) statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;

    const usersByRole: Record<string, number> = {};
    for (const u of users) usersByRole[u.role] = (usersByRole[u.role] ?? 0) + 1;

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

    const driverMap = new Map<string, { name: string; deliveries: number; hours: number }>();
    for (const o of delivered) {
      if (!o.driverId || !o.driver || !o.deliveredAt) continue;
      const entry = driverMap.get(o.driverId) ?? { name: o.driver.name, deliveries: 0, hours: 0 };
      entry.deliveries += 1;
      entry.hours += (o.deliveredAt.getTime() - o.createdAt.getTime()) / 3600000;
      driverMap.set(o.driverId, entry);
    }
    const driverLeague = [...driverMap.values()]
      .map((d) => ({ name: d.name, deliveries: d.deliveries, avgHours: Math.round((d.hours / d.deliveries) * 10) / 10 }))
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