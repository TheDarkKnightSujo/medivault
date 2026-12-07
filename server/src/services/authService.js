const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

let firebaseAuth;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (process.env.NODE_ENV === 'production' && (
    !secret || secret.length < 32 || secret === 'change_this_to_a_long_random_secret'
  )) {
    throw new Error('Set JWT_SECRET to a random secret of at least 32 characters.');
  }
  return secret || 'dev_jwt_secret_change_me';
}

function validateProductionAuthConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  getJwtSecret();
  for (const key of ['FIREBASE_PROJECT_ID', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) {
    if (!process.env[key]?.trim()) throw new Error('Missing production authentication setting: ' + key);
  }
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Firebase Auth emulator mode is disabled in production.');
  }
}

async function verifyFirebaseIdentity(idToken) {
  if (!firebaseAuth) {
    const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
    if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required for Firebase sign-in.');
    firebaseAuth = getAuth(initializeApp({ projectId }, 'medivault-auth'));
  }
  const claims = await firebaseAuth.verifyIdToken(idToken);
  const provider = claims.firebase?.sign_in_provider;
  if (claims.email_verified !== true || !claims.email || !['google.com', 'password'].includes(provider)) {
    throw new Error('A verified email from an allowed Firebase sign-in provider is required.');
  }
  return { email: claims.email.trim().toLowerCase(), name: claims.name, photoUri: claims.picture };
}

/**
 * Hash a plaintext password with a per-user random salt using scrypt.
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verify a plaintext password against a stored scrypt hash (`salt:hex`).
 */
function verifyPassword(password, storedHash) {
  if (!password || !storedHash || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const expectedBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(String(password), salt, expectedBuf.length);
    if (expectedBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, derivedBuf);
  } catch {
    return false;
  }
}

/**
 * Send a 6-digit verification code via SMTP if configured, otherwise log in dev mode.
 */
async function sendSmtpEmail(message) {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass } = process.env;
  if (!host || !user || !pass) return false;
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host, port, secure: port === 465, auth: { user, pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000
  });
  await transporter.sendMail({ from: process.env.SMTP_FROM || user, ...message });
  return true;
}

async function sendVerificationEmail(email, code, purpose) {
  const actions = { reset: 'reset your password', export: 'export your account data', delete: 'delete your account' };
  const instruction = actions[purpose] ? 'Use this code to ' + actions[purpose] + '.' : '';
  const subject = actions[purpose] ? 'MediVault code to ' + actions[purpose] : 'Your MediVault Verification Code';
  const sent = await sendSmtpEmail({
    to: email,
    subject,
    text: 'Your MediVault verification code is: ' + code + '\nThis code expires in 10 minutes.\n' + instruction,
    html: '<p>Your MediVault verification code is: <strong>' + code + '</strong></p><p>This code expires in 10 minutes.</p><p>' + instruction + '</p>'
  });
  if (sent) return { deliveredVia: 'smtp' };

  if (process.env.NODE_ENV === 'production') throw new Error('Email delivery is not configured.');

  console.log('\n================ EMAIL NOTIFICATION DISPATCH (DEV CONSOLE) ================');
  console.log(`TO: ${email}`);
  console.log(`Subject: ${subject}`);
  console.log(`Code: ${code} (expires in 10 minutes)`);
  console.log('===========================================================================\n');

  return { deliveredVia: 'console' };
}

module.exports = {
  hashPassword,
  verifyPassword,
  sendVerificationEmail,
  sendSmtpEmail,
  getJwtSecret,
  validateProductionAuthConfig,
  verifyFirebaseIdentity
};
