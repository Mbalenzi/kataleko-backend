import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { PricingService, Urgency } from '../pricing/pricing.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { AssignDriverDto } from './dto/assign-driver.dto';
import { UpdateLocationDto } from './dto/update-location.dto';
import { SELLER_SHARE } from '../pricing/vehicles';

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private paymentsService: PaymentsService,
    private pricingService: PricingService,
    private dispatchService: DispatchService,
  ) {}

    async updateDriverLocation(driverId: string, lat: number, lng: number) {
    // Update driver's last known position
    await this.prisma.user.update({
      where: { id: driverId },
      data: {
        lastLat: lat,
        lastLng: lng,
        lastLocationAt: new Date(),
      },
    });

    // Get all in-transit orders for this driver
    const orders = await this.prisma.order.findMany({
      where: { driverId, status: 'IN_TRANSIT' },
      select: { id: true },
    });

    // In a production system, you'd push these updates via WebSocket
    // For now, clients will poll the /dispatch/orders/:id/status endpoint
    return { updated: orders.length };
  }

  async initiateCheckout(dto: CreateOrderDto, buyerId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: dto.productId },
      include: { seller: true },
    });

    if (!product) throw new NotFoundException('Product not found');
    if (product.quantity <= 0) throw new BadRequestException('Product out of stock');
    if (product.sellerId === buyerId) throw new BadRequestException('Cannot buy your own product');

    // 🚨 Every order ships with a priced ride: no vehicle, no checkout.
    if (!dto.vehicleType || dto.dropoffLat == null || dto.dropoffLng == null) {
      throw new BadRequestException('Select a delivery vehicle and drop-off location before paying');
    }

    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId }, select: { email: true } });
    const method = dto.paymentMethod ?? 'MTN_MOMO';
    const urgency = (dto.urgency ?? 'STANDARD') as Urgency;

    const { line, pickup } = await this.pricingService.priceSelection(
      dto.productId,
      dto.vehicleType,
      urgency,
      { lat: dto.dropoffLat, lng: dto.dropoffLng },
    );
    const deliveryFee = line.total;
    const delivery = {
      vehicleType: line.vehicle,
      distanceKm: line.roadKm,
      deliveryFee: line.total,
      driverEarnings: line.driverEarnings,
      platformDeliveryFee: line.platformFee,
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      dropoffLat: dto.dropoffLat,
      dropoffLng: dto.dropoffLng,
    };

    const order = await this.prisma.order.create({
      data: {
        productId: product.id,
        buyerId,
        sellerId: product.sellerId,
        amount: product.price,
        status: 'PENDING_PAYMENT',
        urgency,
        ...delivery,
      },
      include: { product: true, seller: true },
    });

    const payable = product.price + deliveryFee;
    const paymentResult = await this.paymentsService.initiate(
      {
        orderId: order.id,
        amount: payable,
        currency: 'UGX',
        description: `${product.title} + delivery (${delivery.vehicleType})`,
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
      payable,
      deliveryFee,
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

    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'IN_ESCROW' },
    });

    // 🔔 Escrow funded = the ring chain starts by itself. No seller action needed.
    this.dispatchService.startChain(orderId).catch(() => {});
    return updated;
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
      data: { driverId: dto.driverId, status: 'IN_TRANSIT', assignedAt: new Date() },
    });
  }

  async updateLocation(orderId: string, dto: UpdateLocationDto, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.driverId !== userId) throw new ForbiddenException('Only the assigned driver can update location');
    if (order.status !== 'IN_TRANSIT') throw new BadRequestException('Order is not in transit');

    await this.prisma.user.update({
      where: { id: userId },
      data: { lastLat: dto.lat, lastLng: dto.lng },
    });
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

    const sellerNet = Math.round(order.amount * SELLER_SHARE);
    const salesCommission = order.amount - sellerNet;
    const hadDriver = !!order.driverId;
    const fare = order.deliveryFee ?? 0;
    const driverPay = hadDriver ? Math.round(order.driverEarnings ?? 0) : 0;
    const deliveryCommission = hadDriver ? fare - driverPay : 0;
    const fareRefund = !hadDriver && fare > 0 ? fare : 0;

    const ops: any[] = [
      this.prisma.order.update({
        where: { id: orderId },
        data: { status: 'DELIVERED', deliveredAt: new Date() },
      }),
      this.prisma.wallet.upsert({
        where: { userId: order.sellerId },
        update: { balance: { increment: sellerNet } },
        create: { userId: order.sellerId, balance: sellerNet },
      }),
    ];
    if (hadDriver && driverPay > 0) {
      ops.push(
        this.prisma.wallet.upsert({
          where: { userId: order.driverId as string },
          update: { balance: { increment: driverPay } },
          create: { userId: order.driverId as string, balance: driverPay },
        }),
      );
    }
    if (fareRefund > 0) {
      ops.push(
        this.prisma.wallet.upsert({
          where: { userId: order.buyerId },
          update: { balance: { increment: fareRefund } },
          create: { userId: order.buyerId, balance: fareRefund },
        }),
      );
    }
    const [updatedOrder] = await this.prisma.$transaction(ops);

    return {
      message: hadDriver
        ? '✅ Delivery confirmed. Two-legged escrow released.'
        : '✅ Delivery confirmed. No driver rode — delivery fare refunded to buyer.',
      releasedToSeller: sellerNet,
      salesCommission,
      driverPayout: driverPay,
      deliveryCommission,
      fareRefund,
      order: updatedOrder,
    };
  }
}