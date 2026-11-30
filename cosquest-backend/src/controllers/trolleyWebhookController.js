// POST /api/trolley/webhook (mounted in server.js BEFORE express.json(): the signature is over
// the raw body). Trolley tells us when a recipient or a payment changes.
// Trolley > Settings > Webhooks: URL https://<server>/api/trolley/webhook, events recipient.* and
// payment.*; its signing secret goes in TROLLEY_WEBHOOK_SECRET on Render.
const trolley = require('../utils/trolley');
const autoPayouts = require('../utils/autoPayouts');

async function receive(req, res) {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  const header = req.get('X-PaymentRails-Signature') || req.get('Trolley-Signature') || req.get('X-Trolley-Signature');
  if (!trolley.verifyWebhook(raw, header)) return res.status(401).json({ error: 'Bad signature.' });
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: 'Bad JSON.' });
  }
  const model = String(event.model || '').toLowerCase();
  const body = event.body || {};
  try {
    if (model === 'recipient') await autoPayouts.recipientUpdate(body.recipient || body);
    if (model === 'payment') await autoPayouts.paymentUpdate(body.payment || body);
    if (model === 'recipient' || model === 'payment') autoPayouts.runDue().catch(() => {});
  } catch (error) {
    console.error('[trolley] webhook failed:', error.message);
    return res.status(500).json({ error: 'Try again.' });
  }
  return res.json({ received: true });
}

module.exports = { receive };
