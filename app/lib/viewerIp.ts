/**
 * The header CloudFront gives each visitor's IP address in (infra/webProtection.ts), for Better Auth's per-IP rate
 * limits. x-forwarded-for won't do: Better Auth takes it only if it holds one address, which a proxy or the visitor can
 * change, and without an address everyone shares one limit. sst.config.ts loads this too, so it imports nothing.
 */
export const VIEWER_IP_HEADER = "x-viewer-ip";
