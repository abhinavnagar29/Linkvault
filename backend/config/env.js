import 'dotenv/config';

const env = process.env;
const isProduction = env.NODE_ENV === 'production';

const int = (value, fallback) => {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
};

const config = {
    isProduction,
    port: int(env.PORT, 3000),
    databaseUrl: env.DATABASE_URL || 'pglite:.data',
    databaseSsl: env.DATABASE_SSL || (isProduction ? 'verify' : 'off'), // verify | no-verify | off
    jwtSecret: env.JWT_SECRET || (isProduction ? '' : 'dev-only-secret-never-used-in-production'),
    frontendOrigins: (env.FRONTEND_URL || 'http://localhost:5173')
        .split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
    maxFileSize: int(env.MAX_FILE_SIZE, 10 * 1024 * 1024),
    cloudinary: {
        cloudName: env.CLOUDINARY_CLOUD_NAME,
        apiKey: env.CLOUDINARY_API_KEY,
        apiSecret: env.CLOUDINARY_API_SECRET,
    },
    gemini: {
        apiKey: env.GEMINI_API_KEY || '',
        baseUrl: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
        chatModel: env.GEMINI_CHAT_MODEL || 'gemini-3.5-flash-lite',
        embedModel: env.GEMINI_EMBED_MODEL || 'gemini-embedding-2',
    },
    google: {
        clientId: env.GOOGLE_CLIENT_ID || '',
        clientSecret: env.GOOGLE_CLIENT_SECRET || '',
        // Tests point these at a local stand-in. Production ignores the override.
        endpoints: !isProduction && env.GOOGLE_TEST_URL
            ? { authorize: `${env.GOOGLE_TEST_URL}/authorize`, token: `${env.GOOGLE_TEST_URL}/token`, keys: `${env.GOOGLE_TEST_URL}/keys` }
            : {
                authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
                token: 'https://oauth2.googleapis.com/token',
                keys: 'https://www.googleapis.com/oauth2/v3/certs',
            },
    },
    mail: { brevoKey: env.BREVO_API_KEY || '', from: env.MAIL_FROM || '' },
};

// Fail at boot, not on the first request, when production is misconfigured.
export function assertConfig(c = config) {
    if (!c.isProduction) return;
    const problems = [];
    if (!env.DATABASE_URL) problems.push('DATABASE_URL is required');
    if (c.jwtSecret.length < 32) problems.push('JWT_SECRET must be at least 32 characters');
    if (!env.FRONTEND_URL) problems.push('FRONTEND_URL is required (your Vercel URL)');
    if (problems.length) throw new Error(`Invalid configuration:\n - ${problems.join('\n - ')}`);
}

export default config;
