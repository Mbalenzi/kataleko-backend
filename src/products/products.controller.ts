import { Controller, Get, Post, Body, Query, UseGuards, Request } from '@nestjs/common';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get('stats')
  stats() {
    return this.productsService.platformStats();
  }

  @Get()
  findAll(@Query('category') category?: string, @Query('search') search?: string) {
    return this.productsService.findAll(category, search);
  }

  @UseGuards(JwtAuthGuard)
  @Post()
  create(@Body() dto: CreateProductDto, @Request() req: any) {
    return this.productsService.create(dto, req.user.userId);
  }
}