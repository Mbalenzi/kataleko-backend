import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PricingService, Urgency } from './pricing.service';
import { QuoteDto } from './dto/quote.dto';
import { VEHICLES, SALE_COMMISSION, DELIVERY_COMMISSION, SELLER_SHARE, DRIVER_SHARE } from './vehicles';

@Controller('pricing')
export class PricingController {
  constructor(private pricing: PricingService) {}

  @Get('vehicles')
  vehicles() {
    return {
      vehicles: VEHICLES,
      economics: { SALE_COMMISSION, SELLER_SHARE, DELIVERY_COMMISSION, DRIVER_SHARE },
    };
  }

  @Post('quote')
  @UseGuards(AuthGuard('jwt'))
  quote(@Body() dto: QuoteDto) {
    return this.pricing.quoteForProduct(
      dto.productId,
      { lat: dto.dropoffLat, lng: dto.dropoffLng },
      (dto.urgency ?? 'STANDARD') as Urgency,
    );
  }
}