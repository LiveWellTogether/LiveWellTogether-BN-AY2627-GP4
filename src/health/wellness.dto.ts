import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { METRIC_RULES, type MetricType } from './score.js';
import { SUMMARY_DAYS, type SummaryRange } from './summary.js';

export class DayQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;
}
export class SummaryQuery {
  @IsIn(Object.keys(SUMMARY_DAYS))
  range!: SummaryRange;
}
export class MetricDto {
  @IsIn(Object.keys(METRIC_RULES))
  type!: MetricType;
  @IsNumber({ allowNaN: false, allowInfinity: false })
  value!: number;
}
export class SaveMetricsDto extends DayQuery {
  @IsArray()
  @ArrayMinSize(0)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => MetricDto)
  metrics!: MetricDto[];
  @IsIn(['manual', 'device'])
  source!: 'manual' | 'device';
  @IsOptional()
  @IsBoolean()
  overrideDevice?: boolean;
  @IsOptional()
  @IsBoolean()
  clearWeight?: boolean;
}
export class PreferencesDto {
  @IsIn(['kg', 'lb']) weightUnit!: 'kg' | 'lb';
  @IsIn(['cm', 'ft']) heightUnit!: 'cm' | 'ft';
  @IsIn(['km', 'mi']) distanceUnit!: 'km' | 'mi';
  @IsIn(['12', '24']) timeFormat!: '12' | '24';
  @IsString() timeZone!: string;
}
