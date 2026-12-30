import dotenv from 'dotenv';

dotenv.config({ override: true });

const cleanEnvValue = (value?: string): string =>
  (value || '')
    .replace(/[\r\n]+/g, '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();

const REQUIRED: string[] = [
  'PORT',
  'NODE_ENV',
  'MONGO_URI',
  'JWT_SECRET',
  'JWT_EXPIRES_IN',
  'BCRYPT_ROUNDS',
];

const missing = REQUIRED.filter((key) => !process.env[key]);

if (missing.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missing.join(', ')}\n` +
      `Copy .env.example to .env and fill in the values.`
  );
}

interface EnvConfig {
  port: number;
  nodeEnv: string;
  mongoUri: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
  allowedOrigins: string[];
  publicProfileBaseUrl: string;
  stripeSecretKey: string;
  stripePublishableKey: string;
  stripeWebhookSecret: string;
  stripeCurrency: string;
  frontendUrl: string;
}

const env: EnvConfig = {
  port: parseInt(process.env.PORT as string, 10) || 5000,
  nodeEnv: process.env.NODE_ENV as string,
  mongoUri: process.env.MONGO_URI as string,
  jwtSecret: process.env.JWT_SECRET as string,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN as string,
  bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS as string, 10) || 12,
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  publicProfileBaseUrl:
    cleanEnvValue(process.env.PUBLIC_PROFILE_BASE_URL) ||
    'http://localhost:5000/api/v1/vendors/public',
  get stripeSecretKey(): string {
    return cleanEnvValue(process.env.STRIPE_SECRET_KEY);
  },
  get stripePublishableKey(): string {
    return cleanEnvValue(process.env.STRIPE_PUBLISHABLE_KEY);
  },
  get stripeWebhookSecret(): string {
    return cleanEnvValue(process.env.STRIPE_WEBHOOK_SECRET);
  },
  get stripeCurrency(): string {
    return (cleanEnvValue(process.env.STRIPE_CURRENCY) || 'gbp').toLowerCase();
  },
  get frontendUrl(): string {
    return (cleanEnvValue(process.env.FRONTEND_URL) || 'http://acwsevents.com').replace(/\/$/, '');
  },
};

export default env;
