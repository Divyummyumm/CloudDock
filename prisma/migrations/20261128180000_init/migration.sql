-- CreateTable
CREATE TABLE `User` (
    `id` VARCHAR(30) NOT NULL,
    `discordId` VARCHAR(32) NOT NULL,
    `discordUsername` VARCHAR(100) NOT NULL,
    `discordGlobalName` VARCHAR(100) NULL,
    `discordAvatar` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `User_discordId_key`(`discordId`),
    INDEX `User_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `UserSession` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `sessionTokenHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `UserSession_sessionTokenHash_key`(`sessionTokenHash`),
    INDEX `UserSession_userId_expiresAt_idx`(`userId`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OAuthState` (
    `id` VARCHAR(30) NOT NULL,
    `stateHash` CHAR(64) NOT NULL,
    `provider` VARCHAR(20) NOT NULL,
    `userId` VARCHAR(30) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `OAuthState_stateHash_key`(`stateHash`),
    INDEX `OAuthState_expiresAt_idx`(`expiresAt`),
    INDEX `OAuthState_userId_provider_idx`(`userId`, `provider`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `GoogleAccount` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `googleAccountId` VARCHAR(100) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `displayName` VARCHAR(100) NULL,
    `avatar` VARCHAR(500) NULL,
    `customName` VARCHAR(80) NULL,
    `connectionStatus` VARCHAR(20) NOT NULL DEFAULT 'connected',
    `lastSyncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `GoogleAccount_userId_connectionStatus_idx`(`userId`, `connectionStatus`),
    UNIQUE INDEX `GoogleAccount_userId_googleAccountId_key`(`userId`, `googleAccountId`),
    UNIQUE INDEX `GoogleAccount_userId_id_key`(`userId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `GoogleOAuthToken` (
    `id` VARCHAR(30) NOT NULL,
    `googleAccountId` VARCHAR(30) NOT NULL,
    `encryptedAccessToken` TEXT NOT NULL,
    `encryptedRefreshToken` TEXT NULL,
    `tokenExpiresAt` DATETIME(3) NULL,
    `encryptionVersion` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `GoogleOAuthToken_googleAccountId_key`(`googleAccountId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DriveFileCache` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `googleAccountId` VARCHAR(30) NOT NULL,
    `googleFileId` VARCHAR(200) NOT NULL,
    `name` VARCHAR(1024) NOT NULL,
    `mimeType` VARCHAR(255) NOT NULL,
    `parentFolderId` VARCHAR(200) NULL,
    `size` BIGINT NULL,
    `modifiedTime` DATETIME(3) NULL,
    `webViewLink` TEXT NULL,
    `thumbnailLink` TEXT NULL,
    `trashed` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `DriveFileCache_userId_googleAccountId_parentFolderId_trashed_idx`(`userId`, `googleAccountId`, `parentFolderId`, `trashed`),
    INDEX `DriveFileCache_userId_name_idx`(`userId`, `name`(191)),
    INDEX `DriveFileCache_userId_modifiedTime_idx`(`userId`, `modifiedTime`),
    UNIQUE INDEX `DriveFileCache_googleAccountId_googleFileId_key`(`googleAccountId`, `googleFileId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `UserPreference` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NOT NULL,
    `theme` VARCHAR(20) NOT NULL DEFAULT 'dark',
    `defaultView` VARCHAR(20) NOT NULL DEFAULT 'list',
    `preferences` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `UserPreference_userId_key`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AuditLog` (
    `id` VARCHAR(30) NOT NULL,
    `userId` VARCHAR(30) NULL,
    `action` VARCHAR(80) NOT NULL,
    `resourceType` VARCHAR(60) NULL,
    `resourceId` VARCHAR(100) NULL,
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AuditLog_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `AuditLog_action_createdAt_idx`(`action`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `UserSession` ADD CONSTRAINT `UserSession_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `GoogleAccount` ADD CONSTRAINT `GoogleAccount_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `GoogleOAuthToken` ADD CONSTRAINT `GoogleOAuthToken_googleAccountId_fkey` FOREIGN KEY (`googleAccountId`) REFERENCES `GoogleAccount`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DriveFileCache` ADD CONSTRAINT `DriveFileCache_userId_googleAccountId_fkey` FOREIGN KEY (`userId`, `googleAccountId`) REFERENCES `GoogleAccount`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DriveFileCache` ADD CONSTRAINT `DriveFileCache_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UserPreference` ADD CONSTRAINT `UserPreference_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AuditLog` ADD CONSTRAINT `AuditLog_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
