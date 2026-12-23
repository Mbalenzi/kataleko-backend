import {
  IsString,
  IsNotEmpty,
  IsNumber,
  IsInt,
  IsOptional,
  IsBoolean,
  IsArray,
  IsDateString,
  Min,
} from 'class-validator';

export class CreateProductDto {
  @IsString() @IsNotEmpty() title: string;

  @IsString() @IsNotEmpty() description: string;

  @IsNumber() @Min(0) price: number;

  @IsInt() @Min(0) quantity: number;

  @IsString() @IsNotEmpty() category: string;

  @IsOptional() @IsBoolean() isPerishable?: boolean;

  @IsOptional() @IsDateString() expiresAt?: string;

  @IsOptional() @IsString() fomoMessage?: string;

  @IsOptional() @IsArray() @IsString({ each: true }) images?: string[];
}