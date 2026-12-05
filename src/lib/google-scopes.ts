/** Upload and link sharing need full Drive access; `drive.file` cannot touch files CloudDock did not create. */
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
export const GOOGLE_SCOPES = `openid email profile ${DRIVE_SCOPE}`;
