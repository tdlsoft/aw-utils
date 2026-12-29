import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsObject, IsOptional, IsString } from 'class-validator';

export class CreateDirectTicketDto {
  @ApiProperty({ example: 'subject-98765' })
  @IsString()
  @IsNotEmpty()
  requesterId!: string;

  @ApiProperty({ example: 'Direct ticket title' })
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
