// Trolley (trolley.com): pays prize winners automatically (team decision, 30 Nov 2026).
// Every call is signed with the API keys; nothing about bank accounts or tax IDs is stored
// by CosQuest: winners enter them in Trolley's own form (the widget).
//
// Render settings (Environment):
//   TROLLEY_ACCESS_KEY      API access key (Trolley > Settings > API keys)
//   TROLLEY_SECRET_KEY      API secret key (same page; secret, never in the app)
//   TROLLEY_WEBHOOK_SECRET  the webhook's signing secret (Trolley > Settings > Webhooks)
//   TROLLEY_API_URL         optional, default https://api.trolley.com
//   TROLLEY_WIDGET_URL      optional, default https://widget.trolley.com
//   PAYOUT_PROVIDER         optional: "manual" switches back to the manual claim form
// IMPORTANT: written from Trolley's published API; check each call in Trolley's sandbox
// before live (paths, field names and the signature format are kept in this one file).
const crypto = require('crypto');

function fail(status, message, code) {
  throw Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
}

const cfg = () => ({
  access: process.env.TROLLEY_ACCESS_KEY || '',
  secret: process.env.TROLLEY_SECRET_KEY || '',
  webhookSecret: process.env.TROLLEY_WEBHOOK_SECRET || '',
  api: String(process.env.TROLLEY_API_URL || 'https://api.trolley.com').replace(/\/$/, ''),
  widget: String(process.env.TROLLEY_WIDGET_URL || 'https://widget.trolley.com').replace(/\/$/, ''),
});

/** Trolley pays winners when its keys are set (and PAYOUT_PROVIDER isn't "manual"). */
const ready = () => Boolean(cfg().access && cfg().secret) && process.env.PAYOUT_PROVIDER !== 'manual';

async function call(method, path, body) {
  if (!ready()) fail(503, 'Trolley is not set up on this server yet (TROLLEY_ACCESS_KEY, TROLLEY_SECRET_KEY).', 'not_configured');
  const c = cfg();
  const ts = Math.floor(Date.now() / 1000);
  const raw = body === undefined ? '' : JSON.stringify(body);
  const signature = crypto.createHmac('sha256', c.secret).update(`${ts}\n${method}\n${path}\n${raw}\n`).digest('hex');
  let response;
  try {
    response = await fetch(`${c.api}${path}`, {
      method,
      headers: { Authorization: `prsign ${c.access}:${signature}`, 'X-PR-Timestamp': String(ts), 'Content-Type': 'application/json' },
      body: raw || undefined,
    });
  } catch (error) {
    fail(502, `Trolley is unreachable: ${error.message}`, 'trolley_unreachable');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok === false) {
    const message = data?.errors?.[0]?.message || data?.message || `Trolley answered ${response.status}`;
    fail(response.status >= 500 ? 502 : response.status, message, 'trolley_error');
  }
  return data || {};
}

/** A recipient for a member (one per member; referenceId = the CosQuest member id). */
async function createRecipient({ referenceId, email, firstName, lastName }) {
  const d = await call('POST', '/v1/recipients', { type: 'individual', referenceId: String(referenceId), email, firstName: firstName || 'CosQuest', lastName: lastName || 'Member' });
  return d.recipient || d;
}

async function getRecipient(id) {
  const d = await call('GET', `/v1/recipients/${encodeURIComponent(id)}`);
  return d.recipient || d;
}

/** { status, compliance, active }: pay only an active recipient whose screening is verified. */
function recipientState(r) {
  const status = String(r?.status || 'incomplete').toLowerCase();
  const compliance = String(r?.complianceStatus || r?.compliance?.status || r?.compliance || '').toLowerCase() || null;
  return { status, compliance, active: status === 'active' };
}

/** Trolley's own form (the widget), signed, for one member: payout method, address, tax form. */
function widgetUrl({ email, referenceId }) {
  if (!ready()) fail(503, 'Trolley is not set up on this server yet.', 'not_configured');
  const c = cfg();
  const params = new URLSearchParams({
    ts: String(Math.floor(Date.now() / 1000)),
    key: c.access,
    email: String(email || ''),
    refid: String(referenceId),
    hideEmail: 'false',
    roEmail: 'true',
    locale: 'en',
    products: 'pay,tax',
  });
  const query = params.toString();
  const sign = crypto.createHmac('sha256', c.secret).update(query).digest('hex');
  return `${c.widget}?${query}&sign=${sign}`;
}

/**
 * One prize payment: a batch with one payment, started at once (batch approval is off).
 * onCreated({ batchId, paymentId }) runs as soon as Trolley has the batch, before it is started,
 * so the caller can save it: if anything fails after that, the caller checks that same batch
 * (startBatch, batchPayment) and never makes a second one.
 */
async function payPrize({ recipientId, amountCents, currency = 'USD', externalId, memo, onCreated }) {
  const created = await call('POST', '/v1/batches', {
    currency,
    description: memo,
    payments: [{ recipient: { id: recipientId }, sourceAmount: (amountCents / 100).toFixed(2), sourceCurrency: currency, memo, externalId: String(externalId) }],
  });
  const batch = created.batch || created;
  let paymentId = batch.payments?.payments?.[0]?.id || batch.payments?.[0]?.id || null;
  if (onCreated) await onCreated({ batchId: batch.id, paymentId });
  await startBatch(batch.id);
  if (!paymentId) paymentId = (await batchPayment(batch.id))?.id || null;
  return { batchId: batch.id, paymentId, status: 'processing' };
}

/** Starts a batch made earlier. Trolley refuses a batch that has already started. */
async function startBatch(batchId) {
  await call('POST', `/v1/batches/${encodeURIComponent(batchId)}/start-processing`);
}

/** The one payment in a prize batch (when its id isn't known yet). */
async function batchPayment(batchId) {
  const list = await call('GET', `/v1/batches/${encodeURIComponent(batchId)}/payments`);
  return (list.payments || [])[0] || null;
}

async function getPayment(batchId, paymentId) {
  const d = await call('GET', `/v1/batches/${encodeURIComponent(batchId)}/payments/${encodeURIComponent(paymentId)}`);
  return d.payment || d;
}

/** The USD balance in cents (null if unknown). */
async function getBalance() {
  const d = await call('GET', '/v1/balances');
  const b = d.balances || d;
  const usd = Array.isArray(b) ? b.find((x) => String(x.currency).toUpperCase() === 'USD') : b.USD || b.usd;
  const amount = Number(usd?.amount ?? usd?.balance ?? usd);
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

/** Webhook signature: header "t=<time>,v1=<hex HMAC-SHA256 of time + raw body>". */
function verifyWebhook(rawBody, header) {
  const secret = cfg().webhookSecret;
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.trim().split('=')));
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 15 * 60) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}${rawBody}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(parts.v1));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { ready, createRecipient, getRecipient, recipientState, widgetUrl, payPrize, startBatch, batchPayment, getPayment, getBalance, verifyWebhook, cfg };
