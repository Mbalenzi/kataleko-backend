import { IsString, IsNotEmpty, IsOptional, IsIn } from 'class-validator';

export class CreateOrderDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsNotEmpty()
  buyerPhone: string;

  @IsOptional()
  @IsIn(['MTN_MOMO', 'AIRTEL_MONEY', 'MPESA_DARAJA'])
  paymentMethod?: string;
}