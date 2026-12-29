import { Controller, Get, Post, Body, Param, Req, UseGuards, ForbiddenException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IsIn, IsNotEmpty, IsNumber, IsString, Min } from 'class-validator';
import { WithdrawalsService } from './withdrawals.service';

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? 'admin@kataleko.ug')
  .split(',')
  .map((s) => s.trim().toLowerCase());

export class CreateWithdrawalDto {
  @IsNumber()
  @Min(1)
  amount: number;

  @IsString()
  @IsIn(['MTN_MOMO', 'AIRTEL_MONEY'])
  network: string;

  @IsString()
  @IsNotEmpty()
  phone: string;
}

@Controller('withdrawals')
@UseGuards(AuthGuard('jwt'))
export class WithdrawalsController {
  constructor(private service: WithdrawalsService) {}

  private uid(req: any): string {
    return req.user?.userId ?? req.user?.sub;
  }

  private admin(req: any) {
    const email = String(req.user?.email ?? req.user?.payload?.email ?? '').toLowerCase();
    if (!ADMIN_EMAILS.includes(email)) throw new ForbiddenException('Owner access only');
  }

  @Post()
  request(@Req() req: any, @Body() dto: CreateWithdrawalDto) {
    return this.service.request(this.uid(req), dto);
  }

  @Get('mine')
  mine(@Req() req: any) {
    return this.service.mine(this.uid(req));
  }

  @Get()
  pending(@Req() req: any) {
    this.admin(req);
    return this.service.pending();
  }

  @Post(':id/approve')
  approve(@Req() req: any, @Param('id') id: string) {
    this.admin(req);
    return this.service.approve(id);
  }

  @Post(':id/reject')
  reject(@Req() req: any, @Param('id') id: string) {
    this.admin(req);
    return this.service.reject(id);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id') id: string) {
    return this.service.cancel(id, this.uid(req));
  }
}