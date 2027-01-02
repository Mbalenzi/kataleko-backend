import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { AssignDriverDto } from './dto/assign-driver.dto';
import { UpdateLocationDto } from './dto/update-location.dto';

@Controller('orders')
@UseGuards(AuthGuard('jwt'))
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('checkout')
  checkout(@Req() req: any, @Body() dto: CreateOrderDto) {
    return this.ordersService.initiateCheckout(dto, req.user.userId);
  }

  @Get('mine')
  mine(@Req() req: any) {
    return this.ordersService.myOrders(req.user.userId);
  }

  @Post(':id/confirm-payment')
  confirmPayment(@Param('id') id: string, @Req() req: any) {
    return this.ordersService.confirmPayment(id, req.user.userId);
  }

  @Post(':id/assign-driver')
  assignDriver(@Param('id') id: string, @Body() dto: AssignDriverDto, @Req() req: any) {
    return this.ordersService.assignDriver(id, dto, req.user.userId);
  }

  @Patch(':id/location')
  updateLocation(@Param('id') id: string, @Body() dto: UpdateLocationDto, @Req() req: any) {
    return this.ordersService.updateLocation(id, dto, req.user.userId);
  }

  @Post(':id/confirm-delivery')
  confirmDelivery(@Param('id') id: string, @Req() req: any) {
    return this.ordersService.confirmDelivery(id, req.user.userId);
  }
}