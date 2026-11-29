import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ALERT_ZONE_RULES, FIRE_ALARM_STAGES } from '../../occupancy/fire-alarm-zones';

export class SetFireAlarmConfigDto {
  @IsIn(FIRE_ALARM_STAGES)
  stages!: string;

  @IsIn(ALERT_ZONE_RULES)
  alertZoneRule!: string;

  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  floors!: string[];

  @IsOptional()
  @IsObject()
  customZones?: Record<string, string[]>;

  @IsOptional()
  @IsObject()
  floorReporting?: Record<string, 'FLOOR' | 'TENANT'>;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  generalAlarmDelayMinutes?: number | null;

  @IsOptional()
  @IsIn(['PMU', 'PANEL_PROGRAMMING'])
  source?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  validatedByName?: string | null;

  @IsOptional()
  @IsDateString()
  validatedAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}
