import { IncidentType } from '@prisma/client';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class TriggerIncidentDto {
  @IsUUID()
  buildingId!: string;

  @IsEnum(IncidentType)
  type!: IncidentType;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  isExercise?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;

  /** Alarme à double étape : étage d'origine de l'alerte. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  originFloor?: string | null;
}
