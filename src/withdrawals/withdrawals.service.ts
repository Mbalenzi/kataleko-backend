import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const MIN_UGX = 1000;

@Injectable()
export class WithdrawalsService {
  constructor(private prisma: PrismaService) {}

  async request(userId: string, dto: { amount: number; network: string; phone: string }) {
    const amount = Math.round(dto.amount);
    if (!Number.isFinite(amount) || amount < MIN_UGX) {
      throw new BadRequestException(`Minimum withdrawal is ${MIN_UGX.toLocaleString()} UGX`);
    }
    if (!/^(\+?256|0)7\d{8}$/.test(dto.phone.replace(/[\s-]/g, ''))) {
      throw new BadRequestException('Use a Uganda mobile number: 077… / 070… or 2567…');
    }
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet || wallet.balance < amount) throw new BadRequestException('Insufficient wallet balance');

    const [withdrawal] = await this.prisma.$transaction([
      this.prisma.withdrawal.create({
        data: { userId, amount, network: dto.network, phone: dto.phone },
      }),
      this.prisma.wallet.update({ where: { userId }, data: { balance: { decrement: amount } } }),
    ]);
    return withdrawal;
  }

  async mine(userId: string) {
    const [wallet, withdrawals] = await Promise.all([
      this.prisma.wallet.findUnique({ where: { userId } }),
      this.prisma.withdrawal.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    ]);
    return { balance: wallet?.balance ?? 0, withdrawals };
  }

  async pending() {
    return this.prisma.withdrawal.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { name: true, email: true } } },
    });
  }

  async approve(id: string) {
    const w = await this.prisma.withdrawal.findUnique({ where: { id } });
    if (!w) throw new NotFoundException('Withdrawal not found');
    if (w.status !== 'PENDING') throw new BadRequestException(`Cannot approve from status ${w.status}`);
    return this.prisma.withdrawal.update({
      where: { id },
      data: { status: 'PAID', reference: `wd_sim_${Date.now()}`, processedAt: new Date() },
    });
  }

  async reject(id: string) {
    const w = await this.prisma.withdrawal.findUnique({ where: { id } });
    if (!w) throw new NotFoundException('Withdrawal not found');
    if (w.status !== 'PENDING') throw new BadRequestException(`Cannot reject from status ${w.status}`);
    const [updated] = await this.prisma.$transaction([
      this.prisma.withdrawal.update({
        where: { id },
        data: { status: 'REJECTED', processedAt: new Date() },
      }),
      this.prisma.wallet.update({ where: { userId: w.userId }, data: { balance: { increment: w.amount } } }),
    ]);
    return updated;
  }

  async cancel(id: string, userId: string) {
    const w = await this.prisma.withdrawal.findUnique({ where: { id } });
    if (!w) throw new NotFoundException('Withdrawal not found');
    if (w.userId !== userId) throw new BadRequestException('Not your withdrawal');
    if (w.status !== 'PENDING') throw new BadRequestException(`Cannot cancel from status ${w.status}`);
    const [updated] = await this.prisma.$transaction([
      this.prisma.withdrawal.update({
        where: { id },
        data: { status: 'CANCELLED', processedAt: new Date() },
      }),
      this.prisma.wallet.update({ where: { userId }, data: { balance: { increment: w.amount } } }),
    ]);
    return updated;
  }
}