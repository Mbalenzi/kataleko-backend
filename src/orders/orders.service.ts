import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { AssignDriverDto } from './dto/assign-driver.dto';
import { UpdateLocationDto } from './dto/update-location.dto';

const KATALEKO_COMMISSION = 0.15;

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private paymentsService: PaymentsService,
  ) {}

  async initiateCheckout(dto: CreateOrderDto, buyerId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: dto.productId },
      include: { seller: true },
    });

    if (!product) throw new NotFoundException('Product not found');
    if (product.quantity <= 0) throw new BadRequestException('Product out of stock');
    if (product.sellerId === buyerId) throw new BadRequestException('Cannot buy your own product');

    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId }, select: { email: true } });
    const method = dto.paymentMethod ?? 'MTN_MOMO';

    const order = await this.prisma.order.create({
      data: {
        productId: product.id,
        buyerId,
        sellerId: product.sellerId,
        amount: product.price,
        status: 'PENDING_PAYMENT',
      },
      include: { product: true, seller: true },
    });

    const paymentResult = await this.paymentsService.initiate(
      {
        orderId: order.id,
        amount: product.price,
        currency: 'UGX',
        description: `Payment for ${product.title}`,
        payerPhone: dto.buyerPhone,
        email: buyer?.email,
        network: method,
      },
      method,
    );

    const updatedOrder = await this.prisma.order.update({
      where: { id: order.id },
      data: { paymentRef: `${method}:${paymentResult.transactionId ?? order.id}` },
    });

    return {
      order: updatedOrder,
      provider: 'KATALEKO_PAYMENTS_GATEWAY',
      paymentResult,
      message: paymentResult.message ?? 'Payment prompt initiated.',
    };
  }

  async myOrders(userId: string) {
    return this.prisma.order.findMany({
      where: { OR: [{ buyerId: userId }, { sellerId: userId }, { driverId: userId }] },
      include: {
        product: true,
        buyer: { select: { name: true, phone: true } },
        seller: { select: { name: true } },
        driver: { select: { name: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async confirmPayment(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== userId) throw new ForbiddenException('Only the buyer can confirm payment');
    if (order.status !== 'PENDING_PAYMENT') throw new BadRequestException(`Cannot confirm payment from status ${order.status}`);

    const ref = order.paymentRef ?? '';
    const idx = ref.indexOf(':');
    const method = idx > -1 ? ref.slice(0, idx) : 'MOCK';
    const txId = idx > -1 ? ref.slice(idx + 1) : ref || order.id;

    const verification = await this.paymentsService.verify(txId, method);
    if (!verification.success) {
      throw new BadRequestException(verification.message ?? 'Provider has not confirmed this payment yet');
    }

    return this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'IN_ESCROW' },
    });
  }

  async assignDriver(orderId: string, dto: AssignDriverDto, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.sellerId !== userId) throw new ForbiddenException('Only the seller can assign a driver');
    if (order.status !== 'IN_ESCROW') throw new BadRequestException('Order must be IN_ESCROW before dispatch');

    const driver = await this.prisma.user.findUnique({ where: { id: dto.driverId } });
    if (!driver || driver.role !== 'driver') throw new BadRequestException('Assigned user is not a driver');

    return this.prisma.order.update({
      where: { id: orderId },
      data: { driverId: dto.driverId, status: 'IN_TRANSIT' },
    });
  }

  async updateLocation(orderId: string, dto: UpdateLocationDto, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.driverId !== userId) throw new ForbiddenException('Only the assigned driver can update location');
    if (order.status !== 'IN_TRANSIT') throw new BadRequestException('Order is not in transit');

    return this.prisma.order.update({
      where: { id: orderId },
      data: { currentLat: dto.lat, currentLng: dto.lng },
    });
  }

  async confirmDelivery(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== userId) throw new ForbiddenException('Only the buyer can confirm delivery');
    if (order.status !== 'IN_TRANSIT' && order.status !== 'IN_ESCROW') {
      throw new BadRequestException(`Cannot deliver from status ${order.status}`);
    }

    const net = order.amount * (1 - KATALEKO_COMMISSION);
    const commission = order.amount - net;

    const [updatedOrder] = await this.prisma.$transaction([
      this.prisma.order.update({
        where: { id: orderId },
        data: { status: 'DELIVERED', deliveredAt: new Date() },
      }),
      this.prisma.wallet.update({
        where: { userId: order.sellerId },
        data: { balance: { increment: net } },
      }),
    ]);

    return {
      message: '✅ Delivery confirmed. Escrow released.',
      releasedToSeller: net,
      katalekoCommission: commission,
      order: updatedOrder,
    };
  }
}