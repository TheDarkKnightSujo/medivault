const express = require('express');
const cors = require('cors');
const { randomInt } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();
const jwt = require('jsonwebtoken');
const { createWorker } = require('tesseract.js');
const pdfModule = require('pdf-parse');

// Helper for extracting text from PDF buffers supporting modern & legacy pdf-parse
async function extractPdfText(buffer) {
  if (typeof pdfModule === 'function') {
    const data = await pdfModule(buffer);
    return data.text || '';
  } else if (pdfModule && pdfModule.PDFParse) {
    const parser = new pdfModule.PDFParse({ data: buffer });
    try {
      const res = await parser.getText();
      return res.text || '';
    } finally {
      await parser.destroy();
    }
  }
  return '';
}

// Shared tesseract worker (lazy init - modern Tesseract v7 async pattern)
let tesseractWorker = null;
async function ensureTesseractWorker() {
  if (tesseractWorker) return tesseractWorker;
  tesseractWorker = await createWorker('eng', 1, { langPath: require('node:path').join(__dirname, '..'), gzip: false, cacheMethod: 'none' });
  return tesseractWorker;
}

// Helper to generate JWT tokens with 6 hour expiry and jti
function generateToken(subject) {
  const secret = authService.getJwtSecret();
  const expiresIn = '6h';
  const jti = uuidv4();
  const token = jwt.sign({ sub: subject, authVersion: 2 }, secret, { expiresIn, jwtid: jti });
  const expiresAt = Date.now() + 6 * 60 * 60 * 1000;
  return { token, expiresAt, jti };
}

const { assertDatabaseReady } = require('./db/initDb');
const { createVaultAuthorization, vaultRouter } = require('./routes/vaultAccess');
const { getVaultAccess } = require('./db/vaultAccess');
const { careAccessRouter } = require('./routes/careAccess');
const { remindersRouter } = require('./routes/reminders');
const { reportDraftsRouter } = require('./routes/reportDrafts');
const { ReportDuplicateError, matchReportDuplicates } = require('./services/reportDuplicates');
const dbQueries = require('./db/queries');
const { BIOMARKER_DICTIONARY, evaluateBiomarker, normalizeBiomarkerId } = require('./services/biomarkerEvaluator');
const { parseReportText } = require('./services/ocrReportParser');
const { parseMedicalReport, parseMedicalDocumentWithVision } = require('./services/llmReportParser');
const { startReportIndexWorker } = require('./services/ragIngestionService');
const { getEmbeddingProvider } = require('./services/embeddingService');
const { formatReportMeasurements, normalizeReviewedMeasurements, presentMeasurement } = require('./services/measurementProvenance');
const {
  MAX_PACKET_REPORTS, validReportIds, parsePacketSelection, matchesSelection, presentReport, presentPacketProfile
} = require('./services/reportSelection');
const { parseReportSource, MAX_TEXT_LENGTH } = require('./services/reportSource');
const { askMedicalAssistant } = require('./services/ragChatService');
const authService = require('./services/authService');
const { hashPassword, verifyPassword, sendVerificationEmail } = authService;
authService.validateProductionAuthConfig();
const { upsertDriveFile } = require('./services/googleDriveService');
const { createReportPdf } = require('./services/reportPdf');
const { passwordResetRouter, accountRecoveryRouter, vaultArchiveRouter } = require('./routes/recovery');
const { issueReplyReceipt, purgeChatReplyReports } = require('./services/chatReplyReports');
const { chatReplyReportsRouter } = require('./routes/chatReplyReports');
const { notify, purgeNotifications } = require('./services/notifications');
const { notificationsRouter } = require('./routes/notifications');
const { purgeExpiredAccountRecovery } = require('./db/accountRecovery');

const app = express();
const PORT = process.env.PORT || 5000;
if (process.env.TRUST_PROXY_HOPS) {
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a nonnegative integer.');
  }
  app.set('trust proxy', trustProxyHops);
}

app.use(cors({
  origin: true,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Google-Access-Token', 'X-Vault-Id']
}));

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Google-Access-Token, X-Vault-Id');
  res.header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.header('Cross-Origin-Resource-Policy', 'cross-origin');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json({ limit: '15mb' }));

// In-Memory Fallback Stores (used when DATABASE_URL is not configured or DB init fails)
let isDbAvailable = false;
const inMemorySessions = new Map();
const fallbackUsersById = new Map();
const fallbackReportsStore = [];
const fallbackMeasurementsStore = {};
const fallbackReportSources = new Map();
const fallbackEmailVerificationCodes = new Map();

function getOrCreateFallbackUser(userId, defaults = {}) {
  if (fallbackUsersById.has(userId)) {
    return fallbackUsersById.get(userId);
  }
  const newUser = {
    id: userId,
    name: defaults.name || '',
    age: 0,
    isMale: true,
    bloodGroup: '',
    heightCm: 0,
    weightKg: 0,
    medicalNotes: '',
    photoUri: defaults.photoUri || null,
    emergencyContact: '',
    email: defaults.email || '',
    googleUid: defaults.googleUid || '',
    passwordHash: defaults.passwordHash || '',
    passwordEmailVerified: Boolean(defaults.passwordEmailVerified),
    phone: '',
    themeMode: 'LIGHT',
    isLoggedIn: Boolean(defaults.isLoggedIn),
    lastDriveSyncEpochMs: 0
  };
  fallbackUsersById.set(userId, newUser);
  return newUser;
}

function sanitizeUser(u) {
  if (!u) return null;
  const { passwordHash, passwordEmailVerified, ...safe } = u;
  return safe;
}

function findFallbackUserByEmail(email) {
  const norm = (email || '').trim().toLowerCase();
  for (const user of fallbackUsersById.values()) {
    if ((user.email || '').trim().toLowerCase() === norm) {
      return user;
    }
  }
  return null;
}

// JWT verification middleware for protected routes
async function verifyToken(req, res, next) {
  const authHeader = req.headers['authorization'] || req.headers['Authorization'];
  if (!authHeader) {
    return res.status(401).json({ success: false, message: 'Missing Authorization header' });
  }
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
  const secret = authService.getJwtSecret();

  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    const userId = payload && payload.sub ? payload.sub : null;
    const jti = payload && (payload.jti || payload.jti === 0) ? payload.jti : null;

    if (payload.authVersion !== 2 || !userId || !jti) {
      return res.status(401).json({ success: false, message: 'Invalid token claims' });
    }

    if (isDbAvailable) {
      try {
        const valid = await dbQueries.isSessionValid(jti, userId);
        if (!valid) {
          return res.status(401).json({ success: false, message: 'Session invalid or expired' });
        }
      } catch (err) {
        console.warn('Session validation DB check failed:');
        return res.status(401).json({ success: false, message: 'Session validation failed' });
      }
    } else {
      if (inMemorySessions.get(jti)?.userId !== userId) {
        return res.status(401).json({ success: false, message: 'Session invalid or expired' });
      }
    }

    req.userId = userId;
    req.token = token;
    req.jti = jti;
    return next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
}

async function persistSession(jti, userId, expiresAt, token) {
  if (isDbAvailable) {
    await dbQueries.createSession(jti, userId, expiresAt);
  } else {
    inMemorySessions.set(jti, { userId, token, expiresAt });
  }
}

function extractGoogleDriveToken(req) {
  return (req.body && req.body.googleAccessToken) || req.headers['x-google-access-token'] || null;
}

const { mountReleaseControls, pauseFeature } = require('./routes/releaseControls');
mountReleaseControls(app, () => isDbAvailable);

const authorizeVault = createVaultAuthorization(() => isDbAvailable);
app.use('/api/auth/password-reset', passwordResetRouter(() => isDbAvailable));
app.use('/api/notifications', verifyToken, notificationsRouter(() => isDbAvailable));
app.use('/api/chat/reports', verifyToken, chatReplyReportsRouter(() => isDbAvailable));
app.use('/api/account', verifyToken, accountRecoveryRouter(() => isDbAvailable));
app.use('/api/drive/archive', verifyToken, pauseFeature('backup'), vaultArchiveRouter(() => isDbAvailable, authorizeVault));
app.use('/api/vaults', verifyToken, pauseFeature('family', req =>
  req.method === 'POST' && (req.path === '/' || req.body?.role !== 'owner')
), vaultRouter(() => isDbAvailable, authorizeVault));
app.use('/api/care', verifyToken, (req, res, next) => {
  if (!isDbAvailable) return res.status(503).json({ success: false, message: 'Clinician sharing requires database storage.' });
  next();
}, careAccessRouter(formatReportMeasurements, authorizeVault));
app.use('/api/reminders', verifyToken, pauseFeature('reminders', req =>
  (req.method === 'POST' && req.path === '/') || (req.method === 'PUT' && req.body?.action === 'edit')
), remindersRouter(() => isDbAvailable, authorizeVault));
app.use('/api/report-drafts', verifyToken, authorizeVault('upload'), reportDraftsRouter(() => isDbAvailable));

function personalDriveOnly(req, res, next) {
  if (req.vault.kind !== 'personal') {
    return res.status(409).json({ success: false, message: 'Google Drive backup is available for the personal vault.' });
  }
  next();
}

async function getVaultProfile(req) {
  if (req.vault.kind !== 'personal') return null;
  return isDbAvailable ? dbQueries.getUserProfile(req.vault.id) : getOrCreateFallbackUser(req.userId);
}

// ================= HEALTH CHECK =================
app.get('/api/health', (req, res) => {
  return res.json({ success: true, isDbAvailable, timestamp: Date.now() });
});

// ================= AUTH ROUTES =================
const sendCodeLimits = makeEmailCodeLimits(20, 3, 'Too many verification codes requested. Try again later.');
const verifyCodeLimits = makeEmailCodeLimits(60, 5, 'Too many verification attempts. Try again later.');

function normalizeAuthEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function makeEmailCodeLimits(ipLimit, emailLimit, message) {
  const options = {
    windowMs: 10 * 60 * 1000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message }
  };
  return [
    rateLimit({ ...options, limit: ipLimit, identifier: 'verification-ip' }),
    rateLimit({
      ...options,
      limit: emailLimit,
      identifier: 'verification-email',
      skip: req => !isAuthEmail(normalizeAuthEmail(req.body?.email)),
      keyGenerator: req => normalizeAuthEmail(req.body?.email)
    })
  ];
}

const isAuthEmail = email => email.length <= 255 && /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(email);
const isVerificationCode = code => typeof code === 'string' && /^\d{6}$/.test(code);

app.post('/api/auth/google-login', async (req, res) => {
  const { idToken } = req.body || {};
  if (typeof idToken !== 'string' || !idToken) {
    return res.status(400).json({ success: false, message: 'Firebase ID token required.' });
  }

  let identity;
  try {
    identity = await authService.verifyFirebaseIdentity(idToken);
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid Firebase identity.' });
  }
  const { email, name, photoUri } = identity;

  let user = null;
  if (isDbAvailable) {
    try {
      user = await dbQueries.findOrCreateVerifiedEmailUser({ email, name, photoUri });
    } catch (err) {
      console.error('Error upserting Google user in DB:');
      return res.status(500).json({ success: false, message: 'Failed to authenticate Google user.' });
    }
  } else {
    let existing = findFallbackUserByEmail(email);
    if (!existing) {
      const userId = `usr_${Date.now()}_${uuidv4().substring(0, 6)}`;
      existing = getOrCreateFallbackUser(userId, {
        email: email.trim().toLowerCase(),
        name: name || '',
        photoUri: photoUri || null,
        isLoggedIn: true
      });
    } else {
      existing.isLoggedIn = true;
      if (name && !existing.name) existing.name = name;
      if (photoUri && !existing.photoUri) existing.photoUri = photoUri;
    }
    user = sanitizeUser(existing);
  }

  const { token, expiresAt, jti } = generateToken(user.id);
  try {
    await persistSession(jti, user.id, expiresAt, token);
  } catch (err) {
    console.warn('Failed to persist session:');
    return res.status(503).json({ success: false, message: 'Unable to start a session. Try signing in again.' });
  }

  return res.json({
    success: true,
    message: `Google authentication successful for ${user.email}`,
    user,
    token,
    expiresAt
  });
});

app.post('/api/auth/email-signup', verifyCodeLimits, async (req, res) => {
  const { email, password, name, code } = req.body || {};
  const normalizedEmail = normalizeAuthEmail(email);
  if (!isAuthEmail(normalizedEmail) || typeof password !== 'string' || password.length < 6 || !isVerificationCode(code)) {
    return res.status(400).json({
      success: false,
      message: 'Valid email, password (minimum 6 characters), and a 6-digit verification code are required.'
    });
  }

  let user;
  try {
    if (!await checkEmailVerificationCode(normalizedEmail, code)) {
      return res.status(401).json({ success: false, message: 'Invalid or expired verification code.' });
    }
    const passwordHash = hashPassword(password);
    if (isDbAvailable) {
      user = await dbQueries.registerVerifiedPassword(normalizedEmail, passwordHash, name);
    } else {
      const existing = findFallbackUserByEmail(normalizedEmail);
      if (existing && !existing.passwordEmailVerified) {
        existing.passwordHash = passwordHash;
        existing.passwordEmailVerified = true;
        existing.isLoggedIn = true;
        user = sanitizeUser(existing);
      } else if (!existing) {
        const userId = 'usr_' + Date.now() + '_' + uuidv4().substring(0, 6);
        user = sanitizeUser(getOrCreateFallbackUser(userId, {
          email: normalizedEmail,
          name: name || 'MediVault User',
          passwordHash,
          passwordEmailVerified: true,
          isLoggedIn: true
        }));
      }
    }
  } catch (err) {
    console.error('Error creating verified password account:');
    return res.status(500).json({ success: false, message: 'Failed to create account.' });
  }
  if (!user) {
    return res.status(409).json({ success: false, message: 'Account with this email already has a verified password.' });
  }

  const { token, expiresAt, jti } = generateToken(user.id);
  try {
    await persistSession(jti, user.id, expiresAt, token);
  } catch (err) {
    console.warn('Failed to persist session:');
    return res.status(503).json({ success: false, message: 'Unable to start a session. Try signing in again.' });
  }

  return res.json({
    success: true,
    message: `Account created successfully for ${user.email}`,
    user,
    token,
    expiresAt
  });
});

app.post('/api/auth/email-login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!isAuthEmail(normalizeAuthEmail(email)) || typeof password !== 'string' || !password) {
    return res.status(400).json({ success: false, message: 'Email and password are required.' });
  }

  let user = null;
  let verifiedPasswordHash;
  if (isDbAvailable) {
    try {
      const dbUser = await dbQueries.findUserByEmail(email);
      if (!dbUser) {
        return res.status(401).json({ success: false, message: 'Invalid email or password.' });
      }
      if (!verifyPassword(password, dbUser.passwordHash)) {
        return res.status(401).json({ success: false, message: 'Invalid email or password.' });
      }
      if (!dbUser.passwordEmailVerified) {
        return res.status(403).json({ success: false, message: 'Verify your email in Sign Up to set a password for this account.' });
      }
      verifiedPasswordHash = dbUser.passwordHash;
      user = await dbQueries.updateUserProfile(dbUser.id, { isLoggedIn: true });
    } catch (err) {
      console.error('Error verifying email login in DB:');
      return res.status(500).json({ success: false, message: 'Authentication error.' });
    }
  } else {
    const fbUser = findFallbackUserByEmail(email);
    if (!fbUser || !verifyPassword(password, fbUser.passwordHash)) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }
    if (!fbUser.passwordEmailVerified) {
      return res.status(403).json({ success: false, message: 'Verify your email in Sign Up to set a password for this account.' });
    }
    fbUser.isLoggedIn = true;
    user = sanitizeUser(fbUser);
  }

  const { token, expiresAt, jti } = generateToken(user.id);
  try {
    if (isDbAvailable) {
      if (!await dbQueries.createSession(jti, user.id, expiresAt, verifiedPasswordHash)) {
        return res.status(401).json({ success: false, message: 'Password changed. Sign in again.' });
      }
    } else {
      await persistSession(jti, user.id, expiresAt, token);
    }
  } catch (err) {
    console.warn('Failed to persist session:');
    return res.status(503).json({ success: false, message: 'Unable to start a session. Try signing in again.' });
  }

  return res.json({
    success: true,
    message: `Signed in successfully as ${user.email}`,
    user,
    token,
    expiresAt
  });
});

app.post('/api/auth/send-email-verification', sendCodeLimits, async (req, res) => {
  const { email } = req.body || {};
  const normalizedEmail = normalizeAuthEmail(email);
  if (!isAuthEmail(normalizedEmail)) {
    return res.status(400).json({ success: false, message: 'Valid email address required.' });
  }

  const code = randomInt(100000, 1000000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000;

  try {
    if (isDbAvailable) {
      await dbQueries.saveEmailVerificationCode(normalizedEmail, code);
    } else {
      fallbackEmailVerificationCodes.set(normalizedEmail, { code, expiresAt });
    }
    const dispatchInfo = await sendVerificationEmail(normalizedEmail, code);
    const responsePayload = {
      success: true,
      message: `Verification code sent to ${normalizedEmail}`,
      email: normalizedEmail,
      deliveredVia: dispatchInfo.deliveredVia
    };
    if (process.env.NODE_ENV !== 'production' && dispatchInfo.deliveredVia === 'console') {
      responsePayload.devPreviewCode = code;
    }
    return res.json(responsePayload);
  } catch (err) {
    console.error('Failed to send verification email:');
    return res.status(500).json({ success: false, message: 'Failed to dispatch verification email.' });
  }
});

async function checkEmailVerificationCode(email, code) {
  const normalizedEmail = normalizeAuthEmail(email);
  if (isDbAvailable) return dbQueries.verifyEmailCode(normalizedEmail, code);

  const entry = fallbackEmailVerificationCodes.get(normalizedEmail);
  if (entry && entry.code === code && entry.expiresAt > Date.now()) {
    fallbackEmailVerificationCodes.delete(normalizedEmail);
    return true;
  }

  return false;
}

app.post('/api/auth/verify-email-code', verifyCodeLimits, async (req, res) => {
  const { email, code } = req.body || {};
  if (!isAuthEmail(normalizeAuthEmail(email)) || !isVerificationCode(code)) {
    return res.status(400).json({ success: false, message: 'Email and verification code are required.' });
  }

  let isValid;
  try {
    isValid = await checkEmailVerificationCode(email, code);
  } catch (err) {
    console.error('Email verification storage error:');
    return res.status(500).json({ success: false, message: 'Failed to verify email code.' });
  }
  if (isValid) {
    return res.json({
      success: true,
      message: 'Email address verified successfully!',
      email: email.trim().toLowerCase()
    });
  }

  return res.status(400).json({ success: false, message: 'Invalid or expired verification code entered.' });
});

app.post('/api/auth/passwordless-verify', verifyCodeLimits, async (req, res) => {
  const { email, code } = req.body || {};
  if (!isAuthEmail(normalizeAuthEmail(email)) || !isVerificationCode(code)) {
    return res.status(400).json({ success: false, message: 'Email and verification code are required.' });
  }

  let isValid;
  try {
    isValid = await checkEmailVerificationCode(email, code);
  } catch (err) {
    console.error('Email verification storage error:');
    return res.status(500).json({ success: false, message: 'Failed to verify email code.' });
  }
  if (!isValid) {
    return res.status(401).json({ success: false, message: 'Invalid or expired passwordless login code.' });
  }

  let user;
  try {
    if (isDbAvailable) {
      const dbUser = await dbQueries.findUserByEmail(email);
      if (dbUser) {
        user = await dbQueries.updateUserProfile(dbUser.id, { isLoggedIn: true });
      } else {
        user = await dbQueries.findOrCreateVerifiedEmailUser({ email, name: normalizeAuthEmail(email).split('@')[0] });
      }
    } else {
      let fbUser = findFallbackUserByEmail(email);
      if (!fbUser) {
        const userId = `usr_${Date.now()}_${uuidv4().substring(0, 6)}`;
        fbUser = getOrCreateFallbackUser(userId, {
          email: email.trim().toLowerCase(),
          name: email.split('@')[0],
          isLoggedIn: true
        });
      } else {
        fbUser.isLoggedIn = true;
      }
      user = sanitizeUser(fbUser);
    }
  } catch (err) {
    console.error('Passwordless account lookup failed:');
    return res.status(500).json({ success: false, message: 'Failed to sign in.' });
  }

  const { token, expiresAt, jti } = generateToken(user.id);
  try {
    await persistSession(jti, user.id, expiresAt, token);
  } catch (err) {
    console.warn('Failed to persist session:');
    return res.status(503).json({ success: false, message: 'Unable to start a session. Try signing in again.' });
  }

  return res.json({
    success: true,
    message: `Passwordless sign-in successful for ${user.email}`,
    user,
    token,
    expiresAt
  });
});

app.post('/api/auth/logout', verifyToken, async (req, res) => {
  const jti = req.jti;
  const userId = req.userId;
  try {
    if (isDbAvailable) {
      await dbQueries.invalidateSession(jti);
      try { await dbQueries.updateUserProfile(userId, { isLoggedIn: false }); } catch { /* ignore */ }
    } else {
      inMemorySessions.delete(jti);
      const fbUser = fallbackUsersById.get(userId);
      if (fbUser) fbUser.isLoggedIn = false;
    }
    return res.json({ success: true, message: 'Logged out and session revoked' });
  } catch (err) {
    console.warn('Failed to revoke session:');
    return res.status(500).json({ success: false, message: 'Failed to revoke session' });
  }
});

app.post('/api/auth/revoke-all-sessions', verifyToken, async (req, res) => {
  const userId = req.userId;
  try {
    if (isDbAvailable) {
      await dbQueries.invalidateSessionsForUser(userId);
      try { await dbQueries.updateUserProfile(userId, { isLoggedIn: false }); } catch { /* ignore */ }
    } else {
      for (const [jti, session] of Array.from(inMemorySessions.entries())) {
        if (session && session.userId === userId) {
          inMemorySessions.delete(jti);
        }
      }
      const fbUser = fallbackUsersById.get(userId);
      if (fbUser) fbUser.isLoggedIn = false;
    }
    return res.json({ success: true, message: 'All sessions revoked for user' });
  } catch (err) {
    console.warn('Failed to revoke sessions for user:');
    return res.status(500).json({ success: false, message: 'Failed to revoke sessions' });
  }
});

// ================= PROFILE & THEME ROUTES =================
app.get('/api/profile', verifyToken, async (req, res) => {
  const userId = req.userId;
  if (isDbAvailable) {
    try {
      const user = await dbQueries.getUserProfile(userId);
      if (user) return res.json({ success: true, profile: user });
      return res.status(404).json({ success: false, message: 'User profile not found' });
    } catch (err) {
      console.warn('Error fetching profile from DB:');
      return res.status(500).json({ success: false, message: 'Failed to fetch profile' });
    }
  }
  const fbUser = getOrCreateFallbackUser(userId);
  return res.json({ success: true, profile: sanitizeUser(fbUser) });
});

app.put('/api/profile', verifyToken, async (req, res) => {
  const userId = req.userId;
  const { name, age, isMale, bloodGroup, heightCm, weightKg, medicalNotes, photoUri, emergencyContact, themeMode } = req.body || {};

  if (isDbAvailable) {
    try {
      const updatedUser = await dbQueries.updateUserProfile(userId, {
        name, age, isMale, bloodGroup, heightCm, weightKg, medicalNotes, photoUri, emergencyContact, themeMode
      });
      if (updatedUser) {
        return res.json({ success: true, message: 'Health profile updated successfully!', profile: updatedUser });
      }
      return res.status(404).json({ success: false, message: 'User profile not found' });
    } catch (err) {
      console.warn('Error updating profile in Neon DB:');
      return res.status(500).json({ success: false, message: 'Failed to update profile' });
    }
  }

  const fbUser = getOrCreateFallbackUser(userId);
  if (name !== undefined) fbUser.name = name;
  if (age !== undefined) fbUser.age = Number(age);
  if (isMale !== undefined) fbUser.isMale = Boolean(isMale);
  if (bloodGroup !== undefined) fbUser.bloodGroup = bloodGroup;
  if (heightCm !== undefined) fbUser.heightCm = Number(heightCm);
  if (weightKg !== undefined) fbUser.weightKg = Number(weightKg);
  if (medicalNotes !== undefined) fbUser.medicalNotes = medicalNotes;
  if (photoUri !== undefined) fbUser.photoUri = photoUri;
  if (emergencyContact !== undefined) fbUser.emergencyContact = emergencyContact;
  if (themeMode !== undefined) fbUser.themeMode = themeMode;

  return res.json({ success: true, message: 'Health profile updated successfully!', profile: sanitizeUser(fbUser) });
});

function saveFallbackSource(report, source) {
  if (!source) return;
  fallbackReportSources.set(report.id, { ...fallbackReportSources.get(report.id), ...source });
  if (source.filename) report.sourceFilename = source.filename;
}

function getFallbackFileDuplicates(userId, file) {
  if (!file) return [];
  return fallbackReportsStore.filter(report =>
    report.userId === userId && fallbackReportSources.get(report.id)?.file?.equals(file)
  ).slice(0, 5).map(report => ({
    id: report.id, title: report.title, dateCollectedEpochMs: report.dateCollectedEpochMs, exact: true
  }));
}

function createFallbackReport(userId, reportData) {
  const { title, labName, dateCollectedEpochMs, notes, measurements, measurementRecords, source, requestId } = reportData;
  if (requestId) {
    const existing = fallbackReportsStore.find(report => report.userId === userId && report.requestId === requestId);
    if (existing) return { ...existing, rawMeasurements: fallbackMeasurementsStore[existing.id] };
  }
  if (reportData.allowDuplicate === false) {
    const existing = fallbackReportsStore.filter(report => report.userId === userId).map(report => ({
      ...report, rawMeasurements: fallbackMeasurementsStore[report.id]
    }));
    const exact = getFallbackFileDuplicates(userId, source?.file);
    const matches = matchReportDuplicates(reportData, existing, exact.map(report => report.id));
    if (matches.length) throw new ReportDuplicateError(matches);
  }
  const id = 'rep_' + uuidv4();
  const { rawMeasurements } = formatReportMeasurements(id, measurements, true, measurementRecords);
  const report = {
    id, userId, requestId,
    title: title || 'Blood Test Report',
    labName: labName || 'Standard Diagnostics',
    dateCollectedEpochMs: dateCollectedEpochMs || Date.now(),
    notes: notes || '',
    measurementRecords: measurementRecords || []
  };
  saveFallbackSource(report, source);
  fallbackReportsStore.unshift(report);
  fallbackMeasurementsStore[id] = rawMeasurements;
  return { ...report, rawMeasurements };
}

// ================= OCR & AUTOMATED REPORT SCANNER ROUTES =================
app.post('/api/reports/ocr-scan', verifyToken, authorizeVault('upload'), async (req, res) => {
  const { reportText, sampleId } = req.body || {};

  let isMale = true;
  if (isDbAvailable) {
    const profile = await getVaultProfile(req).catch(() => null);
    if (profile) isMale = profile.isMale;
  } else {
    isMale = getOrCreateFallbackUser(req.userId).isMale;
  }

  let textToParse = reportText || '';
  if (sampleId === 'apollo_lipid_vitamin') {
    textToParse = `
      APOLLO DIAGNOSTICS - CLINICAL LABORATORY REPORT
      Date of Collection: 2026-09-05

      BIOCHEMISTRY & LIPID PROFILE
      Total Cholesterol: 218.5 mg/dL  (Ref Range: 125 - 200)
      HDL Cholesterol: 54.0 mg/dL    (Ref Range: 40 - 60)
      LDL Cholesterol: 124.0 mg/dL   (Ref Range: 50 - 100)
      Triglycerides: 142.0 mg/dL     (Ref Range: 35 - 150)
      Fasting Blood Sugar: 95.0 mg/dL (Ref Range: 70 - 99)

      VITAMINS & HORMONES
      25-OH Vitamin D: 21.8 ng/mL     (Ref Range: 30 - 100) LOW
      Vitamin B12: 380.0 pg/mL       (Ref Range: 200 - 900)
      TSH: 2.15 mIU/L               (Ref Range: 0.4 - 4.0)
    `;
  } else if (sampleId === 'metropolis_metabolic') {
    textToParse = `
      METROPOLIS HEALTHCARE REPORT
      Patient Health Checkup

      Fasting Glucose: 104.0 mg/dL
      HbA1c: 5.9 %
      Hemoglobin: 14.8 g/dL
      Total Cholesterol: 192.0 mg/dL
      Vitamin D: 34.5 ng/mL
    `;
  }

  if (typeof textToParse !== 'string' || !textToParse.trim() || textToParse.length > MAX_TEXT_LENGTH) {
    return res.status(400).json({
      success: false,
      message: 'Document text or valid scan input is required.'
    });
  }

  const parsedResults = await parseMedicalReport(textToParse, { isMale });

  return res.json({
    success: true,
    message: `OCR Auto-Scan complete! Detected ${parsedResults.totalBiomarkersDetected} biomarker values.`,
    data: { ...parsedResults, extractedText: textToParse }
  });
});

app.post('/api/reports/ocr-upload', verifyToken, authorizeVault('upload'), async (req, res) => {
  const { reportImageBase64, filename, autoSave, requestId } = req.body || {};
  const userId = req.vault.id;

  let isMale = true;
  if (isDbAvailable) {
    const profile = await getVaultProfile(req).catch(() => null);
    if (profile) isMale = profile.isMale;
  } else {
    isMale = getOrCreateFallbackUser(userId).isMale;
  }

  let source;
  try {
    source = parseReportSource({ filename, fileBase64: reportImageBase64 });
    if (!source?.file) throw new Error('Choose a report file to upload.');
    if (autoSave) validateReportRequestId(requestId);
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }

  try {
    const { file, mimeType } = source;
    let extractedText = '';
    if (mimeType === 'application/pdf') {
      extractedText = await extractPdfText(file).catch(() => '');
    } else {
      const worker = await ensureTesseractWorker();
      extractedText = await worker.recognize(file).then(result => result.data.text || '').catch(() => '');
    }
    extractedText = extractedText.replace(/\0/g, '').slice(0, MAX_TEXT_LENGTH);

    const findDuplicates = async () => {
      if (autoSave) return [];
      if (!isDbAvailable) return getFallbackFileDuplicates(userId, file);
      const access = await getVaultAccess(req.userId, userId);
      return access?.permissions.includes('read') && access.permissions.includes('upload')
        ? dbQueries.getReportFileDuplicates(userId, file)
        : [];
    };

    let parsed = null;
    // If text extraction was sparse/empty (e.g., scanned image-only PDF or photo), try Gemini Vision multimodal
    if ((!extractedText || extractedText.trim().length < 40) && process.env.GEMINI_API_KEY) {
      console.log(`Extracted text insufficient (${extractedText.trim().length} chars). Attempting Gemini Vision multimodal parse...`);
      try {
        parsed = await parseMedicalDocumentWithVision(file.toString('base64'), mimeType, { isMale });
      } catch (visionErr) {
        console.warn('Gemini Vision multimodal fallback failed:');
      }
    }

    if (!parsed) {
      if (!extractedText || extractedText.trim().length === 0) {
        return res.status(200).json({
          success: false,
          sourceAccepted: true,
          sourceFilename: source.filename,
          duplicates: await findDuplicates(),
          message: 'No readable text was found. Enter measurements manually to save the original file.'
        });
      }
      console.log(`Extracted ${extractedText.length} characters of document text. Parsing with AI pipeline...`);
      parsed = await parseMedicalReport(extractedText, { isMale });
    }

    if (parsed.parsedBy === 'gemini_vision' && parsed.extractedText) {
      extractedText = parsed.extractedText.replace(/\0/g, '').slice(0, MAX_TEXT_LENGTH);
    }
    let savedReport = null;
    if (autoSave) {
      const reportData = {
        title: parsed.title,
        labName: parsed.labName,
        dateCollectedEpochMs: parsed.dateCollectedEpochMs,
        notes: 'Auto-ingested via ' + parsed.parsedBy.toUpperCase(),
        measurements: parsed.measurements,
        source: { ...source, text: extractedText },
        requestId
      };
      savedReport = isDbAvailable
        ? await dbQueries.createReport(userId, reportData, undefined, req.userId)
        : createFallbackReport(userId, reportData);
    }

    return res.json({
      success: true,
      message: `Report ingested via ${parsed.parsedBy.toUpperCase()}`,
      data: {
        ...parsed,
        extractedText,
        sourceFilename: source.filename,
        duplicates: await findDuplicates(),
        savedReport
      }
    });
  } catch (err) {
    console.error('Document ingestion error:', 'Provider or document processing failed.');
    return res.status(500).json({ success: false, message: 'Could not process the document.' });
  }
});

function validateReportRequestId(requestId) {
  if (requestId !== undefined && (typeof requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId))) {
    throw new Error('Invalid report request ID.');
  }
}

app.get('/api/reports/export', verifyToken, authorizeVault('export', 'report.export'), async (req, res) => {
  try {
    const profile = await getVaultProfile(req);
    const reports = isDbAvailable ? await dbQueries.getAllReports(req.vault.id) : fallbackReportsStore
      .filter(report => report.userId === req.userId)
      .map(report => ({ ...report, rawMeasurements: fallbackMeasurementsStore[report.id] || {} }));
    if (isDbAvailable && !(await getVaultAccess(req.userId, req.vault.id))?.permissions.includes('export')) {
      return res.status(404).json({ success: false, message: 'Vault or permission is unavailable.' });
    }
    return res.json({
      vaultName: req.vault.name,
      kind: req.vault.kind,
      reports: reports.map(report => ({
        ...report, ...formatReportMeasurements(report.id, report.rawMeasurements, profile?.isMale ?? true, report.measurementRecords)
      }))
    });
  } catch (error) {
    console.error('[Report export]', error.code || error.name);
    return res.status(500).json({ success: false, message: 'Could not prepare the report export.' });
  }
});

async function loadReportSelection(req, selection, limit) {
  if (isDbAvailable) return dbQueries.getSelectedReports(req.vault.id, selection, limit);
  return fallbackReportsStore.filter(report => report.userId === req.userId && matchesSelection(report, selection))
    .sort((a, b) => b.dateCollectedEpochMs - a.dateCollectedEpochMs || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map(report => ({ ...report, rawMeasurements: fallbackMeasurementsStore[report.id] || {} }));
}

const selectionUnavailable = res =>
  res.status(404).json({ success: false, message: 'A selected report or permission is unavailable in this vault.' });

app.post('/api/reports/compare', verifyToken, authorizeVault('read', 'report.compare'), async (req, res) => {
  const { reportIds } = req.body || {};
  if (!validReportIds(reportIds, 2, 2)) {
    return res.status(400).json({ success: false, message: 'Select two distinct reports.' });
  }
  try {
    const [reports, profile] = await Promise.all([
      loadReportSelection(req, { kind: 'reports', reportIds }, 2), getVaultProfile(req)
    ]);
    const access = isDbAvailable ? await getVaultAccess(req.userId, req.vault.id) : req.vault;
    if (reports.length !== 2 || !access?.permissions.includes('read')) return selectionUnavailable(res);
    return res.json({ reports: reportIds.map(id => {
      const { notes, ...result } = presentReport(reports.find(report => report.id === id), profile);
      return result;
    }) });
  } catch (error) {
    console.error('[Report comparison]', error.code || error.name);
    return res.status(500).json({ success: false, message: 'Could not compare these reports.' });
  }
});

app.post('/api/reports/appointment-packet', verifyToken, authorizeVault('export', 'report.export'), async (req, res) => {
  let options;
  try {
    options = parsePacketSelection(req.body);
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
  try {
    const [reports, profile] = await Promise.all([
      loadReportSelection(req, options.selection, MAX_PACKET_REPORTS + 1), getVaultProfile(req)
    ]);
    const access = isDbAvailable ? await getVaultAccess(req.userId, req.vault.id) : req.vault;
    if (!access?.permissions.includes('export')) return selectionUnavailable(res);
    if (reports.length > MAX_PACKET_REPORTS) {
      return res.status(422).json({ success: false, message: 'This date range includes more than 100 reports. Narrow the range or select individual reports.' });
    }
    const ids = new Set(reports.map(report => report.id));
    if ((options.selection.kind === 'reports' && options.selection.reportIds.length !== reports.length) ||
      options.comparisons.some(pair => !pair.every(id => ids.has(id)))) return selectionUnavailable(res);
    return res.json({
      vaultId: access.id, vaultName: access.name, kind: access.kind,
      reports: reports.map(report => presentReport(report, profile)),
      comparisons: options.comparisons,
      profile: options.includeProfile ? presentPacketProfile(profile) : null
    });
  } catch (error) {
    console.error('[Appointment packet]', error.code || error.name);
    return res.status(500).json({ success: false, message: 'Could not prepare the appointment packet.' });
  }
});

app.get('/api/reports/:id/source', verifyToken, authorizeVault('source', 'report.download'), async (req, res) => {
  try {
    const source = isDbAvailable
      ? await dbQueries.getReportOriginal(req.params.id, req.vault.id)
      : fallbackReportsStore.some(report => report.id === req.params.id && report.userId === req.userId)
        ? fallbackReportSources.get(req.params.id)
        : null;
    if (!source?.file || (isDbAvailable && !(await getVaultAccess(req.userId, req.vault.id))?.permissions.includes('source'))) {
      return res.status(404).json({ success: false, message: 'Original report file not found.' });
    }
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      success: true,
      filename: source.filename,
      mimeType: source.mimeType,
      fileBase64: source.file.toString('base64')
    });
  } catch (err) {
    console.error('Could not read report source:');
    return res.status(500).json({ success: false, message: 'Could not load original report file.' });
  }
});

// ================= LAB REPORT & BIOMARKER ROUTES =================
app.get('/api/reports/:id', verifyToken, authorizeVault('read', 'report.detail'), async (req, res) => {
  try {
    const report = isDbAvailable ? await dbQueries.getReportById(req.params.id, req.vault.id)
      : fallbackReportsStore.find(item => item.id === req.params.id && item.userId === req.userId);
    if (!report) return res.status(404).json({ success: false, message: 'Report not found.' });
    const [profile, current] = await Promise.all([
      getVaultProfile(req),
      isDbAvailable ? getVaultAccess(req.userId, req.vault.id) : req.vault
    ]);
    if (!current?.permissions.includes('read')) return res.status(404).json({ success: false, message: 'Report not found.' });
    const raw = isDbAvailable ? report.rawMeasurements : fallbackMeasurementsStore[report.id];
    return res.json({ success: true, report: {
      ...report,
      sourceFilename: current.permissions.includes('source') ? report.sourceFilename : null,
      ...formatReportMeasurements(report.id, raw, profile?.isMale ?? true, report.measurementRecords)
    } });
  } catch (error) {
    console.error('[Report detail]', error.code || error.name);
    return res.status(500).json({ success: false, message: 'Could not open report.' });
  }
});

app.get('/api/reports', verifyToken, authorizeVault('read', 'report.read'), async (req, res) => {
  const userId = req.vault.id;
  let reports = [];
  let isMale = true;

  if (isDbAvailable) {
    try {
      const user = await getVaultProfile(req);
      if (user) isMale = user.isMale;
      reports = await dbQueries.getAllReports(userId);
    } catch (err) {
      console.warn('Error fetching reports from Neon DB:');
      return res.status(500).json({ success: false, message: 'Failed to fetch reports' });
    }
  } else {
    isMale = getOrCreateFallbackUser(userId).isMale;
    reports = fallbackReportsStore
      .filter(r => r.userId === userId)
      .map(r => ({
        ...r,
        rawMeasurements: fallbackMeasurementsStore[r.id] || {}
      }));
  }

  const formattedReports = reports.map(rep => {
    const formatted = formatReportMeasurements(rep.id, rep.rawMeasurements, isMale, rep.measurementRecords);
    return {
      ...rep,
      sourceFilename: req.vault.permissions.includes('source') ? rep.sourceFilename : null,
      measurements: formatted.measurements,
      rawMeasurements: formatted.rawMeasurements
    };
  });

  return res.json({ success: true, reports: formattedReports });
});

app.post('/api/reports', verifyToken, authorizeVault('upload', 'report.create'), async (req, res) => {
  const userId = req.vault.id;
  const { title, labName, dateCollectedEpochMs, notes, measurements, measurementRecords, source, requestId, allowDuplicate } = req.body || {};
  let parsedSource;
  let reviewed;
  try {
    validateReportRequestId(requestId);
    parsedSource = parseReportSource(source);
    if (measurementRecords !== undefined) reviewed = normalizeReviewedMeasurements(measurementRecords);
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
  const reportData = { title, labName, dateCollectedEpochMs, notes, measurements, measurementRecords: reviewed, source: parsedSource, requestId, allowDuplicate };
  let isMale;
  let createdReport;
  try {
    const user = isDbAvailable ? await getVaultProfile(req) : getOrCreateFallbackUser(userId);
    isMale = user?.isMale ?? true;
    createdReport = isDbAvailable
      ? await dbQueries.createReport(userId, reportData, undefined, req.userId)
      : createFallbackReport(userId, reportData);
  } catch (err) {
    if (err instanceof ReportDuplicateError) {
      return res.status(409).json({ success: false, message: err.message, duplicates: err.matches });
    }
    console.warn('Error creating report:');
    return res.status(500).json({ success: false, message: 'Failed to create report' });
  }

  req.auditTarget = createdReport.id;
  const formatted = formatReportMeasurements(createdReport.id, createdReport.rawMeasurements, isMale, createdReport.measurementRecords);

  return res.json({
    success: true,
    message: 'Medical report saved successfully!',
    report: {
      ...createdReport,
      measurements: formatted.measurements,
      rawMeasurements: formatted.rawMeasurements
    }
  });
});

app.put('/api/reports/:id', verifyToken, authorizeVault('edit', 'report.edit'), async (req, res) => {
  const userId = req.vault.id;
  const reportId = req.params.id;
  const { title, labName, dateCollectedEpochMs, notes, measurements, measurementRecords, source } = req.body || {};

  let parsedSource;
  let reviewed;
  try {
    parsedSource = parseReportSource(source);
    if (measurementRecords !== undefined) reviewed = normalizeReviewedMeasurements(measurementRecords);
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
  let isMale = true;

  if (isDbAvailable) {
    try {
      const user = await getVaultProfile(req);
      if (user) isMale = user.isMale;

      const updated = await dbQueries.updateReport(
        reportId,
        { title, labName, dateCollectedEpochMs, notes, measurements, measurementRecords: reviewed, source: parsedSource },
        userId
      );
      if (!updated) {
        return res.status(404).json({ success: false, message: 'Report not found.' });
      }

      const formatted = formatReportMeasurements(updated.id, updated.rawMeasurements, isMale, updated.measurementRecords);
      return res.json({
        success: true,
        message: 'Report updated successfully!',
        report: {
          ...updated,
          measurements: formatted.measurements,
          rawMeasurements: formatted.rawMeasurements
        }
      });
    } catch (err) {
      console.warn('Error updating report in Neon DB:');
      return res.status(500).json({ success: false, message: 'Failed to update report' });
    }
  }

  const idx = fallbackReportsStore.findIndex(r => r.id === reportId && r.userId === userId);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Report not found.' });
  }

  isMale = getOrCreateFallbackUser(userId).isMale;
  fallbackReportsStore[idx] = {
    ...fallbackReportsStore[idx],
    title: title !== undefined ? title : fallbackReportsStore[idx].title,
    labName: labName !== undefined ? labName : fallbackReportsStore[idx].labName,
    dateCollectedEpochMs: dateCollectedEpochMs !== undefined ? dateCollectedEpochMs : fallbackReportsStore[idx].dateCollectedEpochMs,
    notes: notes !== undefined ? notes : fallbackReportsStore[idx].notes,
    measurementRecords: reviewed || fallbackReportsStore[idx].measurementRecords || []
  };

  if (reviewed || (measurements && typeof measurements === 'object')) {
    const canonicalMeasurements = {};
    for (const [k, v] of Object.entries(measurements || {})) {
      if (v !== undefined && v !== null && v !== '' && !isNaN(Number(v))) {
        canonicalMeasurements[normalizeBiomarkerId(k)] = Number(v);
      }
    }
    fallbackMeasurementsStore[reportId] = canonicalMeasurements;
  }

  saveFallbackSource(fallbackReportsStore[idx], parsedSource);
  const rawMap = fallbackMeasurementsStore[reportId] || {};
  const formatted = formatReportMeasurements(reportId, rawMap, isMale, fallbackReportsStore[idx].measurementRecords);

  fallbackMeasurementsStore[reportId] = formatted.rawMeasurements;
  return res.json({
    success: true,
    message: 'Report updated successfully!',
    report: {
      ...fallbackReportsStore[idx],
      measurements: formatted.measurements,
      rawMeasurements: formatted.rawMeasurements
    }
  });
});

app.delete('/api/reports/:id', verifyToken, authorizeVault('delete', 'report.delete'), async (req, res) => {
  const userId = req.vault.id;
  const reportId = req.params.id;

  if (isDbAvailable) {
    try {
      const deleted = await dbQueries.deleteReport(reportId, userId);
      if (!deleted) {
        return res.status(404).json({ success: false, message: 'Report not found.' });
      }
      return res.json({ success: true, message: 'Report deleted successfully from Neon DB.' });
    } catch (err) {
      console.warn('Error deleting report from Neon DB:');
      return res.status(500).json({ success: false, message: 'Failed to delete report' });
    }
  }

  const idx = fallbackReportsStore.findIndex(r => r.id === reportId && r.userId === userId);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Report not found.' });
  }
  fallbackReportsStore.splice(idx, 1);
  delete fallbackMeasurementsStore[reportId];
  fallbackReportSources.delete(reportId);
  return res.json({ success: true, message: 'Report deleted successfully.' });
});

// ================= BIOMARKER TRENDS API =================
app.get('/api/trends/:biomarkerId', verifyToken, authorizeVault('read', 'report.trends'), async (req, res) => {
  const userId = req.vault.id;
  const bioId = normalizeBiomarkerId(req.params.biomarkerId);
  const timeframe = (req.query.timeframe || 'all').toLowerCase();
  const days = { '6m': 180, '1y': 365, '2y': 730 }[timeframe];
  const cutoff = days ? Date.now() - days * 86400000 : 0;
  try {
    const user = isDbAvailable ? await getVaultProfile(req) : getOrCreateFallbackUser(userId);
    const raw = isDbAvailable ? await dbQueries.getBiomarkerTrendPoints(userId, bioId)
      : fallbackReportsStore.filter(report => report.userId === userId).map(report => ({
        reportId: report.id, reportTitle: report.title, dateEpochMs: report.dateCollectedEpochMs,
        value: fallbackMeasurementsStore[report.id]?.[bioId],
        provenance: report.measurementRecords?.find(record => record.biomarkerId === bioId)
      }));
    const numeric = raw.filter(point => point.dateEpochMs >= cutoff && Number.isFinite(point.value)
      && (!point.provenance || point.provenance.normalizedValue !== null));
    // Historic catalog-assumed units and verified units must not share a series.
    const hasReviewed = numeric.some(point => point.provenance);
    const trendPoints = numeric.filter(point => Boolean(point.provenance) === hasReviewed)
      .sort((a, b) => a.dateEpochMs - b.dateEpochMs)
      .map(({ reportId, reportTitle, dateEpochMs, value, provenance }) => {
        const measurement = presentMeasurement(bioId, value, provenance, user?.isMale ?? true);
        return {
          reportId, reportTitle, dateEpochMs, value, unit: measurement.unit,
          status: measurement.status, statusLabel: measurement.statusLabel,
          minNormal: measurement.referenceRangeMin, maxNormal: measurement.referenceRangeMax,
          referenceRangeText: measurement.referenceRangeText, referenceRangeSource: measurement.referenceRangeSource,
          valueSource: measurement.valueSource
        };
      });
    return res.json({ success: true, biomarkerId: bioId, timeframe, trendPoints });
  } catch (err) {
    console.warn('Error fetching trends:');
    return res.status(500).json({ success: false, message: 'Failed to fetch trends' });
  }
});

// ================= GOOGLE DRIVE CLOUD SYNC & RESTORE API =================
app.post(['/api/drive/sync', '/api/drive/restore'], verifyToken, (req, res) => {
  res.status(410).json({ success: false, message: 'Update MediVault and open Backup and account to back up or preview an existing Drive restore.' });
});

app.post('/api/reports/:id/save-to-drive', verifyToken, authorizeVault('export', 'report.export'), personalDriveOnly, async (req, res) => {
  const userId = req.vault.id;
  const reportId = req.params.id;
  const googleAccessToken = extractGoogleDriveToken(req);

  if (!googleAccessToken) {
    return res.status(400).json({
      success: false,
      requiresGoogleDriveAuth: true,
      message: 'Google Drive authorization required to save report to Drive.'
    });
  }

  const syncTime = Date.now();
  let report = null;
  let rawMeasurements = {};

  if (isDbAvailable) {
    report = await dbQueries.getReportById(reportId, userId);
    if (report) rawMeasurements = report.rawMeasurements;
  } else {
    report = fallbackReportsStore.find(r => r.id === reportId && r.userId === userId);
    rawMeasurements = fallbackMeasurementsStore[reportId] || {};
  }

  if (!report) {
    return res.status(404).json({ success: false, message: 'Report not found.' });
  }

  try {
    const profile = await getVaultProfile(req);
    const { measurements } = formatReportMeasurements(report.id, rawMeasurements, profile?.isMale ?? true, report.measurementRecords);
    const pdf = await createReportPdf(report, measurements);
    if (isDbAvailable && !(await getVaultAccess(req.userId, userId))?.permissions.includes('export')) {
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }
    const safeTitle = (report.title || 'report').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    const uploaded = await upsertDriveFile(googleAccessToken, safeTitle + '_' + report.id + '.pdf', pdf, 'application/pdf');

    return res.json({
      success: true,
      message: `Medical report "${report.title}" saved to Google Drive!`,
      reportId,
      driveFileId: uploaded.id,
      driveSynced: true,
      lastDriveSyncEpochMs: syncTime
    });
  } catch (err) {
    const reasons = err.reasons || [];
    const needsDriveAuth = err.statusCode === 401 || reasons.some(reason =>
      ['ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'insufficientPermissions'].includes(reason));
    const disabled = reasons.some(reason => ['accessNotConfigured', 'SERVICE_DISABLED', 'API_DISABLED'].includes(reason));
    const message = needsDriveAuth ? 'Reconnect Google Drive to save this report.'
      : disabled ? 'Enable the Google Drive API in the project used for MediVault sign-in.'
      : reasons.includes('storageQuotaExceeded') ? 'Google Drive is out of storage.'
      : err.statusCode === 403 ? 'Google Drive denied permission to write to the MediVault folder.'
      : 'Could not save the report to Google Drive. Try again.';
    return res.status(needsDriveAuth ? 424 : 502).json({
      success: false, requiresGoogleDriveAuth: needsDriveAuth, message
    });
  }
});

// ================= RAG CHAT & CLINICAL INTELLIGENCE API (Pillar 3) =================
app.post('/api/chat/ask', verifyToken, authorizeVault('chat', 'report.chat'), async (req, res) => {
  if (!isDbAvailable) return res.status(503).json({ success: false, message: 'Report chat requires database storage.' });
  const { query, history } = req.body || {};
  if (!query || typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ success: false, message: 'Clinical query string is required.' });
  }

  try {
    const userId = req.vault.id;
    const result = await askMedicalAssistant(userId, query.trim(), history || [], { sharedReportsOnly: req.vault.kind === 'family' });
    const current = await getVaultAccess(req.userId, userId);
    if (!current?.permissions.includes('chat')) return res.status(404).json({ success: false, message: 'Vault or permission is unavailable.' });
    await notify('chat_reply', { userId: req.userId });
    return res.json({ success: true, ...result, replyReceipt: issueReplyReceipt(req, result.answer) });
  } catch (err) {
    console.error('[RAG API] Error answering clinical chat query:');
    return res.status(500).json({ success: false, message: 'Could not answer the query.' });
  }
});

app.post('/api/chat/sync-embeddings', verifyToken, authorizeVault('edit', 'report.reindex'), async (req, res) => {
  try {
    const userId = req.vault.id;
    if (!isDbAvailable) return res.status(503).json({ success: false, message: 'Report indexing requires database storage.' });
    const totalReports = await dbQueries.queueUserReportsForIndexing(userId);
    return res.status(202).json({
      success: true,
      message: 'Reports queued for indexing.',
      stats: { totalReports }
    });
  } catch (err) {
    console.error('[RAG API] Vector sync failed:');
    return res.status(500).json({ success: false, message: 'Could not queue reports for indexing.' });
  }
});

app.get('/api/chat/status', verifyToken, authorizeVault('chat'), async (req, res) => {
  try {
    const userId = req.vault.id;
    const provider = getEmbeddingProvider();
    const [chunksCount, pendingReports] = isDbAvailable
      ? await Promise.all([dbQueries.getChunksCount(userId, provider), dbQueries.getPendingReportCount(userId, provider)])
      : [0, 0];
    return res.json({
      success: true,
      isDbAvailable,
      vectorEngine: isDbAvailable ? 'Neon pgvector (1536-dim)' : 'In-Memory Fallback',
      chunksIndexed: chunksCount,
      pendingReports,
      embeddingProvider: provider,
      llmModels: {
        primary: process.env.GROQ_API_KEY ? 'Groq (GPT-OSS 120B / Llama 3.3)' : null,
        secondary: process.env.GEMINI_API_KEY ? 'Google Gemini Flash' : null
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Express's default error handler can print malformed request bodies in development.
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request exceeds the upload limit.' });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Request JSON is invalid.' });
  }
  console.error('[API] Unhandled request error');
  return res.status(500).json({ success: false, message: 'Could not complete the request.' });
});

// Start DB Initialization & Server listening
async function startServer() {
  isDbAvailable = false;
  const allowMemory = process.env.NODE_ENV !== 'production' && process.env.ALLOW_IN_MEMORY_STORAGE === 'true';
  if (process.env.DATABASE_URL) {
    await assertDatabaseReady();
    isDbAvailable = true;
  } else if (!allowMemory) {
    throw new Error('DATABASE_URL is required. Set ALLOW_IN_MEMORY_STORAGE=true only for disposable development data.');
  }

  if (!isDbAvailable) console.warn('[MediVault] Running in explicit in-memory development mode. Data will be lost on restart.');
  const server = app.listen(PORT, () => {
    console.log('MediVault Node.js Express API server listening on port ' + server.address().port);
  });
  if (isDbAvailable) {
    const cleanup = () => Promise.allSettled([dbQueries.deleteExpiredDrafts(), purgeExpiredAccountRecovery(), purgeNotifications(), purgeChatReplyReports()])
      .then(results => {
        for (const result of results) {
          if (result.status === 'rejected') console.warn('Could not remove expired records:', result.reason.code || result.reason.name);
        }
      });
    cleanup();
    const expiryTimer = setInterval(cleanup, 3600000).unref();
    server.once('close', () => clearInterval(expiryTimer));
    server.once('close', startReportIndexWorker());
  }
  return server;
}

if (require.main === module) {
  startServer().catch(error => {
    console.error('[MediVault] Startup failed. Check database migration readiness and deployment configuration.',
      error.code || error.name);
    process.exit(1);
  });
}

module.exports = { app, startServer, extractPdfText };
