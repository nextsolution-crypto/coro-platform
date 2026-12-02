import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateWebActivationDto {
  @IsInt()
  @Min(60)
  @Max(900)
  ttlSeconds = 600;
}

export class ActivateWebDisplayDto {
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @IsString()
  @Length(8, 128)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  keyId!: string;

  @IsObject()
  publicKeyJwk!: Record<string, unknown>;
}

export class ConfirmWebDisplayDto {
  @IsUUID()
  publicationId!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class RevokeWebSessionDto {
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class PlayReportItemDto {
  @IsUUID()
  contentId!: string;

  @IsInt()
  @Min(1)
  @Max(2000)
  plays!: number;

  @IsInt()
  @Min(0)
  @Max(86400)
  seconds!: number;
}

export class PlayReportDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PlayReportItemDto)
  items!: PlayReportItemDto[];
}
