-- AlterTable: every existing drive starts as read-only; upload and sharing are switched on per drive.
ALTER TABLE `GoogleAccount`
    ADD COLUMN `accessLevel` VARCHAR(10) NOT NULL DEFAULT 'read';
