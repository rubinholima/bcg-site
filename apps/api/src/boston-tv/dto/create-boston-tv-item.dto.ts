import { IsIn, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';

export class CreateBostonTvPlaylistItemDto {
  @IsString()
  @IsIn(['competition_center', 'image_url', 'video_url', 'youtube_video', 'iptv_stream', 'vmix_stream', 'ndi_stream'])
  contentType!: string;

  @IsString()
  @MinLength(1)
  url!: string;

  @IsOptional()
  @IsInt()
  durationSeconds?: number;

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
  repeatCount?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(86400)
  repeatDurationSeconds?: number;
}
