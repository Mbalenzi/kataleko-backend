import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';

const ALLOWED_ORIGINS = [
  'https://kataleko-frontend.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
];

@WebSocketGateway({
  cors: {
    origin: ALLOWED_ORIGINS,
  },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server;

  private onlineUsers = new Map<string, string>();

  constructor(private jwtService: JwtService, private prisma: PrismaService) {}

  async handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth?.token;
      if (!token) {
        client.disconnect();
        return;
      }
      const payload = this.jwtService.verify(String(token));
      client.data.user = { userId: payload.sub, email: payload.email };
      this.onlineUsers.set(payload.sub, client.id);
      client.emit('authenticated', { userId: payload.sub });
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    const userId = client.data.user?.userId;
    if (userId && this.onlineUsers.get(userId) === client.id) {
      this.onlineUsers.delete(userId);
      client.broadcast.emit('presence', { userId, online: false });
    }
  }

  private async participantOrder(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return null;
    if (![order.buyerId, order.sellerId, order.driverId].includes(userId)) return null;
    return order;
  }

  @SubscribeMessage('join_order')
  async joinOrder(client: Socket, payload: { orderId: string }) {
    const user = client.data.user;
    const order = await this.participantOrder(payload.orderId, user.userId);
    if (!order) return { event: 'error', data: { message: 'Order not found or not a participant' } };

    const room = `order-${payload.orderId}`;
    await client.join(room);

    const history = await this.prisma.chatMessage.findMany({
      where: { orderId: payload.orderId },
      orderBy: { createdAt: 'asc' },
      include: { sender: { select: { id: true, name: true, role: true } } },
    });
    client.emit('chat_history', history);
    this.server.to(room).emit('presence', { userId: user.userId, online: true });
    return { event: 'joined', data: { room } };
  }

  @SubscribeMessage('chat_message')
  async onMessage(client: Socket, payload: { orderId: string; text: string }) {
    const user = client.data.user;
    const order = await this.participantOrder(payload.orderId, user.userId);
    if (!order) return { event: 'error', data: { message: 'Not a participant of this order' } };

    const text = String(payload.text ?? '').trim().slice(0, 2000);
    if (!text) return { event: 'error', data: { message: 'Empty message' } };

    const saved = await this.prisma.chatMessage.create({
      data: {
        orderId: payload.orderId,
        senderId: user.userId,
        text,
        readBy: [user.userId],
      },
      include: { sender: { select: { id: true, name: true, role: true } } },
    });
    this.server.to(`order-${payload.orderId}`).emit('chat_message', saved);
  }

  @SubscribeMessage('mark_read')
  async markRead(client: Socket, payload: { orderId: string }) {
    const user = client.data.user;
    const order = await this.participantOrder(payload.orderId, user.userId);
    if (!order) return { event: 'error', data: { message: 'Not a participant of this order' } };

    const messages = await this.prisma.chatMessage.findMany({ where: { orderId: payload.orderId } });
    const unread = messages.filter((m) => !m.readBy.includes(user.userId));
    if (unread.length === 0) return { event: 'read_ack', data: { count: 0 } };

    await this.prisma.chatMessage.updateMany({
      where: { id: { in: unread.map((m) => m.id) } },
      data: { readBy: { push: user.userId } },
    });

    this.server.to(`order-${payload.orderId}`).emit('message_read', {
      orderId: payload.orderId,
      readBy: user.userId,
      count: unread.length,
    });
    return { event: 'read_ack', data: { count: unread.length } };
  }

  @SubscribeMessage('typing')
  async onTyping(client: Socket, payload: { orderId: string; isTyping: boolean }) {
    const user = client.data.user;
    const order = await this.participantOrder(payload.orderId, user.userId);
    if (!order) return { event: 'error', data: { message: 'Not a participant of this order' } };
    client.to(`order-${payload.orderId}`).emit('typing', { userId: user.userId, isTyping: payload.isTyping });
  }

  // 🚨 LIVE GPS DELIVERY STREAM 🚨
  @SubscribeMessage('update_location')
  async updateLocation(client: Socket, payload: { orderId: string; lat: number; lng: number }) {
    const user = client.data.user;
    const order = await this.prisma.order.findUnique({ where: { id: payload.orderId } });

    if (!order || order.driverId !== user.userId) {
      return { event: 'error', data: { message: 'Only the assigned driver can stream location' } };
    }
    if (order.status !== 'IN_TRANSIT') {
      return { event: 'error', data: { message: 'Order is not in transit' } };
    }

    await this.prisma.order.update({
      where: { id: payload.orderId },
      data: { currentLat: payload.lat, currentLng: payload.lng },
    });

    this.server.to(`order-${payload.orderId}`).emit('location_update', {
      orderId: payload.orderId,
      lat: payload.lat,
      lng: payload.lng,
      driverId: user.userId,
      at: new Date().toISOString(),
    });
    return { event: 'location_ack', data: { lat: payload.lat, lng: payload.lng } };
  }
}