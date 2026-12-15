-- CreateEnum
CREATE TYPE "LoopMode" AS ENUM ('OFF', 'TRACK', 'QUEUE');

-- CreateEnum
CREATE TYPE "PlaybackEventType" AS ENUM ('STARTED', 'COMPLETED', 'SKIPPED', 'STOPPED', 'ERROR');

-- CreateEnum
CREATE TYPE "ServiceLevel" AS ENUM ('INFO', 'WARN', 'ERROR');

-- CreateTable
CREATE TABLE "Guild" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "iconHash" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Guild_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "avatarHash" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Track" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "spotifyId" TEXT,
    "title" TEXT NOT NULL,
    "artist" TEXT NOT NULL,
    "album" TEXT,
    "artworkUrl" TEXT,
    "durationMs" INTEGER NOT NULL,
    "uri" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Track_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaybackSession" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "voiceChannelId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "tracksPlayed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PlaybackSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaybackEvent" (
    "id" BIGSERIAL NOT NULL,
    "type" "PlaybackEventType" NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT,
    "trackId" TEXT NOT NULL,
    "sessionId" TEXT,
    "listenedMs" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlaybackEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommandUsage" (
    "id" BIGSERIAL NOT NULL,
    "guildId" TEXT,
    "userId" TEXT NOT NULL,
    "command" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "errorCode" TEXT,
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommandUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuildSettings" (
    "guildId" TEXT NOT NULL,
    "volume" INTEGER NOT NULL DEFAULT 100,
    "loopMode" "LoopMode" NOT NULL DEFAULT 'OFF',
    "textChannelId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuildSettings_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "UserStatistics" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tracksRequested" INTEGER NOT NULL DEFAULT 0,
    "listenedMs" BIGINT NOT NULL DEFAULT 0,
    "commandsUsed" INTEGER NOT NULL DEFAULT 0,
    "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserStatistics_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateTable
CREATE TABLE "ListeningStatistics" (
    "guildId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "hour" INTEGER NOT NULL,
    "plays" INTEGER NOT NULL DEFAULT 0,
    "completed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "listenedMs" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ListeningStatistics_pkey" PRIMARY KEY ("guildId","day","hour")
);

-- CreateTable
CREATE TABLE "ServiceHeartbeat" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" TEXT NOT NULL,
    "gatewayStatus" TEXT NOT NULL,
    "gatewayPingMs" INTEGER,
    "lavalinkStatus" TEXT NOT NULL,
    "lavalinkNodes" INTEGER NOT NULL DEFAULT 0,
    "guildCount" INTEGER NOT NULL DEFAULT 0,
    "activeSessions" INTEGER NOT NULL DEFAULT 0,
    "errorsLastHour" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ServiceHeartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceEvent" (
    "id" BIGSERIAL NOT NULL,
    "level" "ServiceLevel" NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DashboardSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "avatarHash" TEXT,
    "accessTokenEnc" TEXT NOT NULL,
    "guildsJson" JSONB NOT NULL,
    "guildsFetchedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DashboardSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Guild_active_idx" ON "Guild"("active");

-- CreateIndex
CREATE UNIQUE INDEX "Track_key_key" ON "Track"("key");

-- CreateIndex
CREATE INDEX "Track_artist_idx" ON "Track"("artist");

-- CreateIndex
CREATE INDEX "Track_album_idx" ON "Track"("album");

-- CreateIndex
CREATE INDEX "PlaybackSession_guildId_startedAt_idx" ON "PlaybackSession"("guildId", "startedAt");

-- CreateIndex
CREATE INDEX "PlaybackSession_endedAt_idx" ON "PlaybackSession"("endedAt");

-- CreateIndex
CREATE INDEX "PlaybackEvent_guildId_createdAt_idx" ON "PlaybackEvent"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "PlaybackEvent_type_createdAt_idx" ON "PlaybackEvent"("type", "createdAt");

-- CreateIndex
CREATE INDEX "PlaybackEvent_trackId_type_idx" ON "PlaybackEvent"("trackId", "type");

-- CreateIndex
CREATE INDEX "PlaybackEvent_userId_createdAt_idx" ON "PlaybackEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PlaybackEvent_createdAt_idx" ON "PlaybackEvent"("createdAt");

-- CreateIndex
CREATE INDEX "CommandUsage_command_createdAt_idx" ON "CommandUsage"("command", "createdAt");

-- CreateIndex
CREATE INDEX "CommandUsage_createdAt_idx" ON "CommandUsage"("createdAt");

-- CreateIndex
CREATE INDEX "CommandUsage_guildId_createdAt_idx" ON "CommandUsage"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "CommandUsage_success_createdAt_idx" ON "CommandUsage"("success", "createdAt");

-- CreateIndex
CREATE INDEX "UserStatistics_userId_idx" ON "UserStatistics"("userId");

-- CreateIndex
CREATE INDEX "UserStatistics_guildId_listenedMs_idx" ON "UserStatistics"("guildId", "listenedMs");

-- CreateIndex
CREATE INDEX "ListeningStatistics_day_idx" ON "ListeningStatistics"("day");

-- CreateIndex
CREATE INDEX "ServiceEvent_createdAt_idx" ON "ServiceEvent"("createdAt");

-- CreateIndex
CREATE INDEX "DashboardSession_userId_idx" ON "DashboardSession"("userId");

-- CreateIndex
CREATE INDEX "DashboardSession_expiresAt_idx" ON "DashboardSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "PlaybackSession" ADD CONSTRAINT "PlaybackSession_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackEvent" ADD CONSTRAINT "PlaybackEvent_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackEvent" ADD CONSTRAINT "PlaybackEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackEvent" ADD CONSTRAINT "PlaybackEvent_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackEvent" ADD CONSTRAINT "PlaybackEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PlaybackSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandUsage" ADD CONSTRAINT "CommandUsage_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandUsage" ADD CONSTRAINT "CommandUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuildSettings" ADD CONSTRAINT "GuildSettings_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStatistics" ADD CONSTRAINT "UserStatistics_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStatistics" ADD CONSTRAINT "UserStatistics_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListeningStatistics" ADD CONSTRAINT "ListeningStatistics_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;
