export function hashSecret(value: string): string;
export function safeEqual(left: string, right: string): boolean;
export function encryptAesGcm(plaintext: string, key: Buffer): string;
export function decryptAesGcm(payload: string, key: Buffer): string;
