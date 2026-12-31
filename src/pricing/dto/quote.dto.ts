import { IsIn, IsNumber, IsOptional, IsString } from 'class-validator';

export class QuoteDto {
  @IsString()
  productId: string;

  @IsNumber()
  dropoffLat: number;

  @IsNumber()
  dropoffLng: number;

  @IsOptional()
  @IsIn(['ECONOMY', 'STANDARD', 'EXPRESS'])
  urgency?: string;
}