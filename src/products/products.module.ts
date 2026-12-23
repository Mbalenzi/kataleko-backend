import { Module } from '@nestjs/common';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { PrismaService } from '../prisma/prisma.service';
import { AuthModule } from '../auth/auth.module'; // 🚨 CRITICAL IMPORT

@Module({
  imports: [AuthModule], // 🚨 MUST BE HERE
  controllers: [ProductsController],
  providers: [ProductsService, PrismaService],
})
export class ProductsModule {}