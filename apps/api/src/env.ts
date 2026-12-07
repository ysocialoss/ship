import { z } from 'zod';

try {
  process.loadEnvFile();
} catch {
  // No .env file: rely on the real environment.
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  /** 32 random bytes, base64. Generate with: node -e "console.log(crypto.randomBytes(32).toString('base64'))" */
  TOTP_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64-encoded'),
  /** Comma-separated origins allowed to make state-changing requests (CSRF defence). */
  ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  TOTP_ISSUER: z.string().default('Ship'),
  /** Set when running behind a reverse proxy so req.ip and secure cookies work. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /**
   * Header that carries the real client address, e.g. CF-Connecting-IP behind Cloudflare. Only
   * trusted when the request comes from a private address. Prefer this over TRUST_PROXY when the
   * X-Forwarded-For chain is unreliable.
   */
  CLIENT_IP_HEADER: z
    .string()
    .regex(/^[A-Za-z0-9-]+$/, 'must be a header name')
    .optional(),
  /**
   * Whether the session cookie is Secure (HTTPS only, with the __Host- prefix). Defaults to on in
   * production. Set to "false" only when serving over plain HTTP on a trusted network.
   */
  SECURE_COOKIES: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const secureCookies = env.SECURE_COOKIES ?? isProd;
