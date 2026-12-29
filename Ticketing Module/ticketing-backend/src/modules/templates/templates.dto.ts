import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested
} from 'class-validator';

export class AdoptTemplateDto {
  @ApiProperty({ example: 'customer_onboarding_DT_customer_ing' })
  @IsString()
  @IsNotEmpty()
  libraryCode!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customName?: string;
}

export class TemplateItemDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  key!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  parentKey?: string | null;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  title!: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  sequence?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresApproval?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  approverRole?: string | null;
}

export class TemplateDependencyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  itemKey!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  dependsOnKey!: string;
}

export class CreateTemplateDto {
  @ApiProperty({ example: 'customer_onboarding_DT_customer_ing' })
  @IsString()
  @IsNotEmpty()
  code!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ type: [TemplateItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TemplateItemDto)
  items!: TemplateItemDto[];

  @ApiPropertyOptional({ type: [TemplateDependencyDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TemplateDependencyDto)
  dependencies?: TemplateDependencyDto[];
}
