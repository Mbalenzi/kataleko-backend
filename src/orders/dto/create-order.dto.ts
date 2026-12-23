import { IsString, IsNotEmpty, IsNumber } from 'class-validator';

export class CreateOrderDto {
  @IsString() @IsNotEmpty() productId: string;
  @IsString() @IsNotEmpty() buyerPhone: string; // For Mobile Money push
}