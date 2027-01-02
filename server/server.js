require('dotenv').config();

const express = require('express');
const cors = require('cors');

const app = express();

const PORT = Number(process.env.PORT) || 5000;
const CLIENT_ORIGIN = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// The API key is read ONLY from the server environment (.env). Never hardcode it.
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || '').trim();
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const OPENAI_IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || 'dall-e-3';
const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const demoMode = !OPENAI_API_KEY;

// --- Credits (server-side, in-memory; no database/login in this step) ---
const STARTING_CREDITS = 20;
const CHAT_COST = 1;
const IMAGE_COST = 5;
const creditStore = new Map();

function creditKey(req) {
  const body = req.body || {};
  const raw =
    (typeof body.userId === 'string' && body.userId.trim()) ||
    req.get('x-user-id') ||
    req.ip ||
    'guest';
  return String(raw).slice(0, 128);
}

function getCredits(key) {
  if (!creditStore.has(key)) creditStore.set(key, STARTING_CREDITS);
  return creditStore.get(key);
}

function spendCredits(key, cost) {
  const remaining = getCredits(key) - cost;
  creditStore.set(key, remaining);
  return remaining;
}

function outOfCredits(res, remaining) {
  return res.status(402).json({
    error: 'Not enough credits. Please add more credits to continue.',
    creditsRemaining: remaining,
  });
}

// --- Middleware ---
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || CLIENT_ORIGIN.includes(origin)) return callback(null, true);
      return callback(new Error('Origin not allowed by CORS'));
    },
  })
);
app.use(express.json({ limit: '64kb' }));

async function callOpenAI(path, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(`${OPENAI_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = (data && data.error && data.error.message) || `HTTP ${response.status}`;
      console.error(`OpenAI request failed (${path}): ${detail}`);
      const err = new Error('AI provider request failed. Please try again.');
      err.status = (response.status === 401 || response.status === 403) ? 401 : response.status === 402 ? 402 : response.status === 429 ? 429 : 502; err.code = err.status === 401 ? 'invalid_api_key' : err.status === 402 ? 'insufficient_credits' : err.status === 429 ? 'rate_limited' : 'upstream_error'; if (err.status === 401) err.message = 'Invalid API key on the server. Set a valid OPENAI_API_KEY, then try again.'; if (err.status === 402) err.message = 'Not enough credits. Please add more credits to continue.';
      throw err;
    }
    return data;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutErr = new Error('AI provider timed out. Please try again.');
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

// --- Routes ---
app.get('/api/health', (req, res) => {
  res.json({ ok: true, demoMode });
});

app.get('/api/credits', (req, res) => {
  const key = cleanText(req.query.userId || req.get('x-user-id') || req.get('x-userid'), 128) || req.ip || 'guest';
  res.json({ creditsRemaining: getCredits(key), demoMode });
});

app.post('/api/chat', async (req, res, next) => {
  try {
    const message = cleanText(req.body && req.body.message, 4000);
    if (!message) {
      return res.status(400).json({ error: 'Message is required.' });
    }
    const key = creditKey(req);
    const remainingBefore = getCredits(key);
    if (remainingBefore < CHAT_COST) return outOfCredits(res, remainingBefore);
    let reply;
    if (demoMode) {
      reply = `Demo mode reply: I received your message "${message}". Add OPENAI_API_KEY to server/.env and restart the server to get real AI replies.`;
    } else {
      const data = await callOpenAI('/chat/completions', {
        model: OPENAI_MODEL,
        messages: [
          { role: 'system', content: 'You are PaidGPT, a helpful AI assistant. Reply clearly and concisely.' },
          { role: 'user', content: message },
        ],
      });
      reply =
        data && data.choices && data.choices[0] && data.choices[0].message &&
        typeof data.choices[0].message.content === 'string'
          ? data.choices[0].message.content.trim()
          : '';
      if (!reply) {
        return res.status(502).json({ error: 'AI provider returned an empty reply. Please try again.' });
      }
    }
    const creditsRemaining = spendCredits(key, CHAT_COST);
    return res.json({ reply, creditsRemaining, demoMode });
  } catch (err) {
    return next(err);
  }
});

const ALLOWED_IMAGE_SIZES = ['256x256', '512x512', '1024x1024', '1792x1024', '1024x1792'];

app.post('/api/image', async (req, res, next) => {
  try {
    const prompt = cleanText(req.body && req.body.prompt, 1000);
    if (!prompt) {
      return res.status(400).json({ error: 'Prompt is required.' });
    }
    const style = cleanText(req.body && req.body.style, 60);
    const requestedSize = cleanText(req.body && req.body.size, 32);
    const size = ALLOWED_IMAGE_SIZES.includes(requestedSize) ? requestedSize : '1024x1024';
    const key = creditKey(req);
    const remainingBefore = getCredits(key);
    if (remainingBefore < IMAGE_COST) return outOfCredits(res, remainingBefore);
    const fullPrompt = style && style.toLowerCase() !== 'none' ? `${style} style: ${prompt}` : prompt;
    let imageUrl;
    if (demoMode) {
      const label = encodeURIComponent(fullPrompt.slice(0, 80));
      imageUrl = `https://placehold.co/${size}/1e293b/ffffff?text=${label}`;
    } else {
      const data = await callOpenAI('/images/generations', {
        model: OPENAI_IMAGE_MODEL,
        prompt: fullPrompt,
        n: 1,
        size: size === '256x256' || size === '512x512' ? '1024x1024' : size,
      });
      const item = data && Array.isArray(data.data) ? data.data[0] : null;
      if (item && typeof item.url === 'string' && item.url) {
        imageUrl = item.url;
      } else if (item && typeof item.b64_json === 'string' && item.b64_json) {
        imageUrl = `data:image/png;base64,${item.b64_json}`;
      } else {
        return res.status(502).json({ error: 'AI provider returned no image. Please try again.' });
      }
    }
    const creditsRemaining = spendCredits(key, IMAGE_COST);
    return res.json({ imageUrl, creditsRemaining, demoMode });
  } catch (err) {
    return next(err);
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  const status = err && Number.isInteger(err.status) ? err.status : 500;
  if (status >= 500) console.error('Server error:', err && err.message ? err.message : err);
  return res.status(status).json({
    error: status >= 500 ? 'Something went wrong. Please try again.' : err.message || 'Request failed.', code: err.code || 'request_failed', code: err.code || (status === 401 ? 'invalid_api_key' : status === 402 ? 'insufficient_credits' : status === 429 ? 'rate_limited' : 'request_failed'), code: err.code || (status === 401 ? 'invalid_api_key' : status === 402 ? 'insufficient_credits' : status === 429 ? 'rate_limited' : 'request_failed'),
  });
});

app.listen(PORT, () => {
  console.log(`PaidGPT server running on http://localhost:${PORT}`);
  console.log(demoMode ? 'Demo mode: OPENAI_API_KEY not set, using demo replies.' : 'Real AI mode: OpenAI key loaded from environment.');
});
