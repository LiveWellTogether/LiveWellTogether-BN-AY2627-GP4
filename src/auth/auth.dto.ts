import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';

const PLATFORMS = ['native', 'web'] as const;

export class SessionDto {
  @IsOptional()
  @IsIn(['ios', 'android'])
  nativeOS?: 'ios' | 'android';
  @IsOptional()
  @IsString()
  @MaxLength(80)
  modelName?: string;
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  idToken!: string;

  /** Random id the app creates on first start and keeps on the device. */
  @IsString()
  @Length(16, 128)
  deviceId!: string;

  @IsIn(PLATFORMS)
  platform!: (typeof PLATFORMS)[number];
}

export class VerifyCodeDto {
  @IsString()
  @Length(10, 64)
  challengeId!: string;

  @IsString()
  @Length(6, 6)
  code!: string;
}

export class RefreshDto {
  @IsString()
  @MaxLength(256)
  refreshToken!: string;

  @IsString()
  @Length(16, 128)
  deviceId!: string;
}

export class LogoutDto {
  @IsString()
  @MaxLength(256)
  refreshToken!: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
