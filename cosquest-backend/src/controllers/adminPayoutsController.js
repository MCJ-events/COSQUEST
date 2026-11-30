// Admin > Ledger & approvals > Payouts: the automatic payouts (Trolley).
//   GET  /api/admin/payouts/overview   provider, paused, Trolley balance, due within a week, alerts
//   POST /api/admin/payouts/run        run the payout job now (it also runs every hour and on Trolley's news)
//   POST /api/admin/payouts/topups     super admins: record money sent to Trolley { amountCents, reference }
const autoPayouts = require('../utils/autoPayouts');
const { recordAudit } = require('../utils/audit');
const { isSuperAdmin } = require('../utils/superAdmin');

function answer(res, error) {
  if (error.status) return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
  throw error;
}

async function overview(req, res) {
  return res.json(await autoPayouts.overview());
}

async function run(req, res) {
  try {
    const out = await autoPayouts.runDue();
    const event = await recordAudit(req.admin, { action: 'payouts.run', area: 'payments', target: { type: 'payouts', id: null, label: 'Run payouts now' }, after: out });
    return res.json({ ...out, auditEvent: `EV-${event.number}` });
  } catch (error) {
    return answer(res, error);
  }
}

async function topUp(req, res) {
  if (!isSuperAdmin(req.admin)) return res.status(403).json({ error: 'Only super admins can record a Trolley top-up.' });
  try {
    const tx = await autoPayouts.recordTopUp(req.admin, req.body || {});
    const event = await recordAudit(req.admin, { action: 'payouts.topup', area: 'payments', target: { type: 'ledger', id: null, label: String(req.body?.reference || '') }, after: { amountCents: req.body?.amountCents } });
    return res.status(201).json({ ok: true, transaction: tx?.tx ? `TX-${tx.tx.number}` : null, auditEvent: `EV-${event.number}` });
  } catch (error) {
    return answer(res, error);
  }
}

module.exports = { overview, run, topUp };
