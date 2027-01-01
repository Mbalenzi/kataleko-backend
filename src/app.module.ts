import { AdminModule } from './admin/admin.module';
import { WithdrawalsModule } from './withdrawals/withdrawals.module';
import { PricingModule } from './pricing/pricing.module';
import { DispatchModule } from './dispatch/dispatch.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaService } from './prisma/prisma.service';
import { AuthModule } from './auth/auth.module';
import { ProductsModule } from './products/products.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentsModule } from './payments/payments.module';
import { ChatModule } from './chat/chat.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    AuthModule,
    ProductsModule,
    OrdersModule,
    PaymentsModule,
    ChatModule,
    AdminModule,
    WithdrawalsModule,
    PricingModule,
    DispatchModule,
  ],
  controllers: [AppController],
  providers: [AppService, PrismaService],
})
export class AppModule {}