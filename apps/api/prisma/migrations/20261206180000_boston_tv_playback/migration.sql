-- BCG TV: loop da playlist e modo de reprodução por item.
-- Playlists existentes recebem repeatContinuously = true (o player já reiniciava a sequência).

ALTER TABLE "BostonTvPlaylist" ADD COLUMN "repeatContinuously" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "BostonTvPlaylistItem" ADD COLUMN "playbackMode" TEXT NOT NULL DEFAULT 'once';
ALTER TABLE "BostonTvPlaylistItem" ADD COLUMN "repeatCount" INTEGER;
ALTER TABLE "BostonTvPlaylistItem" ADD COLUMN "repeatDurationSeconds" INTEGER;
