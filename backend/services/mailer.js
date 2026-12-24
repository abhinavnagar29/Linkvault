import config from '../config/env.js';

export const mailEnabled = Boolean(config.mail.brevoKey && config.mail.from);
export const canSendMail = mailEnabled || !config.isProduction;

// Uses HTTPS because Render's free tier blocks the SMTP ports.
async function deliver(to, subject, text) {
    if (!mailEnabled) {
        if (!config.isProduction) console.log(`[dev] Email to ${to}: ${subject}\n${text}\n`);
        return;
    }
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': config.mail.brevoKey, 'content-type': 'application/json' },
        body: JSON.stringify({ sender: { name: 'LinkVault', email: config.mail.from }, to: [{ email: to }], subject, textContent: text }),
        signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Email provider returned ${res.status}`);
}

// Never awaited by a request: waiting would reveal which addresses have accounts.
const send = (...args) => { deliver(...args).catch((error) => console.error('Email failed:', error.message)); };
const site = config.frontendOrigins[0];

export const sendResetEmail = (to, token) => send(to, 'Reset your LinkVault password',
    `Use this link within 15 minutes to choose a new password:\n\n${site}/reset-password/${token}\n\nIf you did not ask for this, ignore this email.`);
export const sendVerifyEmail = (to, token) => send(to, 'Confirm your email for LinkVault',
    `Confirm this address within 24 hours, in the browser where you are logged in:\n\n${site}/verify-email/${token}\n\nIf you do not have a LinkVault account, ignore this email.`);
export const sendEmailChanged = (to) => send(to, 'Your LinkVault email was changed',
    'Your account now uses a different email address. If you did not do this, your account may be compromised.');
