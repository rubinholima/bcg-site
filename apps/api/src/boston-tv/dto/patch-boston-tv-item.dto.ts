import { IsIn, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';

export class PatchBostonTvPlaylistItemDto {
  @IsOptional()
  @IsString()
  contentType?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  url?: string;

  @IsOptional()
  @IsInt()
  durationSeconds?: number | null;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsString()
  @IsIn(['once', 'count', 'duration', 'infinite'])
  playbackMode?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  repeatCount?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(86400)
  repeatDurationSeconds?: number | null;
}
