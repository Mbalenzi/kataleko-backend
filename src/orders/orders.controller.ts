import { Controller, Get, Post, Patch, Body, Param, UseGuards, Request } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { AssignDriverDto } from './dto/assign-driver.dto';
import { UpdateLocationDto } from './dto/update-location.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @UseGuards(JwtAuthGuard)
  @Post('checkout')
  checkout(@Body() dto: CreateOrderDto, @Request() req: any) {
    return this.ordersService.initiateCheckout(dto, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('mine')
  mine(@Request() req: any) {
    return this.ordersService.myOrders(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/confirm-payment')
  confirmPayment(@Param('id') id: string, @Request() req: any) {
    return this.ordersService.confirmPayment(id, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/assign-driver')
  assignDriver(@Param('id') id: string, @Body() dto: AssignDriverDto, @Request() req: any) {
    return this.ordersService.assignDriver(id, dto, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id/location')
  updateLocation(@Param('id') id: string, @Body() dto: UpdateLocationDto, @Request() req: any) {
    return this.ordersService.updateLocation(id, dto, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/confirm-delivery')
  confirmDelivery(@Param('id') id: string, @Request() req: any) {
    return this.ordersService.confirmDelivery(id, req.user.userId);
  }
}