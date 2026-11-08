import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const SEXES = ['female', 'male', 'other', 'prefer_not'] as const;
export const ACTIVITY_PREFS = ['outdoor', 'gym', 'home', 'sports', 'walking'] as const;
export const FREQUENCIES = ['low', 'medium', 'high'] as const;
export const MAIN_GOALS = ['lose_weight', 'keep_fit', 'build_strength', 'stay_active'] as const;

/** Same limits as the app (apps/mobile/src/lib/validation.ts). */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(90000)
  @Matches(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/)
  avatarDataUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  displayName?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'birthDate must be YYYY-MM-DD' })
  birthDate?: string;

  @IsOptional()
  @IsIn(SEXES)
  sex?: (typeof SEXES)[number];

  @IsOptional()
  @IsNumber()
  @Min(100)
  @Max(230)
  heightCm?: number;

  @IsOptional()
  @IsNumber()
  @Min(25)
  @Max(300)
  weightKg?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ACTIVITY_PREFS.length)
  @IsIn(ACTIVITY_PREFS, { each: true })
  activityPrefs?: string[];

  @IsOptional()
  @IsIn(FREQUENCIES)
  weeklyFrequency?: (typeof FREQUENCIES)[number];

  @IsOptional()
  @IsIn(MAIN_GOALS)
  mainGoal?: (typeof MAIN_GOALS)[number];

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(50000)
  stepGoal?: number;

  @IsOptional()
  @IsBoolean()
  setupDone?: boolean;
}

export class DailyEntryDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsInt()
  @Min(0)
  @Max(200000)
  steps!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(300000)
  distanceM?: number;
}
