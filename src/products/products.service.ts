import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateProductDto, sellerId: string) {
    const expiresAt = dto.isPerishable
      ? dto.expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000)
      : dto.expiresAt ?? null;

    const viewers = Math.floor(Math.random() * 40) + 10;
    const discount = Math.floor(Math.random() * 15) + 8;
    const fomoMessage =
      dto.fomoMessage ??
      `⚠️ FLASH HARVEST ALERT: ${viewers} Kampala restaurants are viewing this ${dto.title} batch! Buy in the next 24 hours before it rots. Counter-offer NOW for an extra ${discount}% off! Harvest the deals before they rot!`;

    return this.prisma.product.create({
      data: {
        title: dto.title,
        description: dto.description,
        price: dto.price,
        quantity: dto.quantity,
        category: dto.category,
        isPerishable: dto.isPerishable ?? false,
        expiresAt,
        fomoMessage,
        images: dto.images ?? [],
        sellerId,
      },
      include: { seller: { select: { name: true, phone: true } } },
    });
  }

  async findAll(category?: string, search?: string) {
    return this.prisma.product.findMany({
      where: {
        ...(category ? { category } : {}),
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: { seller: { select: { name: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async platformStats() {
    const [delivered, deals, orders] = await this.prisma.$transaction([
      this.prisma.order.aggregate({ where: { status: 'DELIVERED' }, _sum: { amount: true }, _count: true }),
      this.prisma.product.count({
        where: { OR: [{ isPerishable: false }, { expiresAt: { gt: new Date() } }] },
      }),
      this.prisma.order.count(),
    ]);

    const gmv = delivered._sum.amount ?? 0;
    return {
      gmvTransacted: gmv,
      commissionEarned: gmv * 0.15,
      deliveredOrders: delivered._count,
      liveDeals: deals,
      totalOrders: orders,
    };
  }
}