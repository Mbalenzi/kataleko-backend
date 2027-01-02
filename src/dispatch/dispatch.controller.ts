import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IsInt, IsString, Max, Min } from 'class-validator';
import { DispatchService } from './dispatch.service';

export class RequestDispatchDto {
  @IsString()
  orderId: string;
}

export class RateDto {
  @IsString()
  orderId: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;
}

@Controller('dispatch')
@UseGuards(AuthGuard('jwt'))
export class DispatchController {
  constructor(private dispatch: DispatchService) {}

  private uid(req: any): string {
    return req.user?.userId ?? req.user?.sub;
  }

  @Post('request')
  request(@Req() req: any, @Body() dto: RequestDispatchDto) {
    return this.dispatch.requestDispatch(dto.orderId, this.uid(req));
  }

  @Get('offers')
  offers(@Req() req: any) {
    return this.dispatch.myOffers(this.uid(req));
  }

  @Post('offers/:id/accept')
  accept(@Req() req: any, @Param('id') id: string) {
    return this.dispatch.respond(id, this.uid(req), true);
  }

  @Post('offers/:id/reject')
  reject(@Req() req: any, @Param('id') id: string) {
    return this.dispatch.respond(id, this.uid(req), false);
  }

  @Post('rate')
  rate(@Req() req: any, @Body() dto: RateDto) {
    return this.dispatch.rate(dto.orderId, this.uid(req), dto.rating);
  }

  @Get('live/:orderId')
  live(@Req() req: any, @Param('orderId') orderId: string) {
    return this.dispatch.live(orderId, this.uid(req));
  }

  @Get('status/:orderId')
  status(@Param('orderId') orderId: string) {
    return this.dispatch.status(orderId);
  }
}