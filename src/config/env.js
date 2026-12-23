// Loads .env, validates it and exits early if anything required is missing.
// Require this before any other project module.
const path = require('path');
const { z } = require('zod');

require('dotenv').config({
  path: path.join(__dirname, '..', '..', '.env'),
  quiet: true,
});

const envSchema = z.object({
  MONGO_URI: z.string(),
  NODE_ENV: z.enum(['development', 'production', 'test'], {
    error: 'must be development, production or test',
  }),
  FRONTEND_URL: z
    .url({ protocol: /^https?$/, error: 'must be an http(s) URL' })
    .refine((value) => !value.includes('*'), 'must not contain a wildcard')
    // Browsers send the Origin header without a path or trailing slash.
    .transform((value) => new URL(value).origin),
  PORT: z.coerce
    .number({ error: 'must be a port number' })
    .int('must be a port number')
    .min(0, 'must be a port number')
    .max(65535, 'must be a port number')
    .optional(),
}).superRefine(({ NODE_ENV, FRONTEND_URL }, ctx) => {
  // This also runs when the value is not a URL, which is reported separately.
  if (!URL.canParse(FRONTEND_URL)) return;
  const { hostname } = new URL(FRONTEND_URL);
  const isLocal = /^(localhost|.+\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])$/.test(hostname);
  if (NODE_ENV === 'production' && isLocal) {
    ctx.addIssue({
      code: 'custom',
      path: ['FRONTEND_URL'],
      message: 'must not be localhost in production',
    });
  }
});

// An empty value counts as missing.
const raw = Object.fromEntries(
  Object.keys(envSchema.shape)
    .map((key) => [key, process.env[key]?.trim()])
    .filter(([, value]) => value)
);

const result = envSchema.safeParse(raw);

if (!result.success) {
  const missing = [];
  const invalid = [];
  for (const issue of result.error.issues) {
    const name = issue.path[0];
    if (name in raw) invalid.push(`${name} (${issue.message})`);
    else missing.push(name);
  }
  // console.error, not the logger: this must be visible in production too.
  // Only names are printed, never values.
  if (missing.length) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  if (invalid.length) {
    console.error(`Invalid environment variables: ${invalid.join(', ')}`);
  }
  process.exit(1);
}

module.exports = {
  mongoUri: result.data.MONGO_URI,
  nodeEnv: result.data.NODE_ENV,
  frontendUrl: result.data.FRONTEND_URL,
  port: result.data.PORT ?? 5000,
  isProduction: result.data.NODE_ENV === 'production',
};
