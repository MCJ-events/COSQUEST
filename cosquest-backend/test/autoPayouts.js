// Automatic prize payouts through Trolley (Trolley's API replaced by a stand-in).
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const PrizeClaim = require('../src/models/PrizeClaim');
const PayeeAccount = require('../src/models/PayeeAccount');
const LedgerTransaction = require('../src/models/LedgerTransaction');
const prizes = require('../src/utils/prizes');
const trolley = require('../src/utils/trolley');
const autoPayouts = require('../src/utils/autoPayouts');
const { signToken } = require('../src/utils/token');

async function run(baseUrl) {
  let ok = 0;
  let bad = 0;
  const check = (cond, name, value) => {
    if (cond) { ok += 1; console.log(`  ok  - ${name}`); }
    else { bad += 1; console.log(`FAIL - ${name}`, JSON.stringify(value)?.slice(0, 1200)); }
  };
  async function request(method, path, token, body, headers = {}) {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  }
  const env = { a: process.env.TROLLEY_ACCESS_KEY, s: process.env.TROLLEY_SECRET_KEY, w: process.env.TROLLEY_WEBHOOK_SECRET, h: process.env.PRIZE_HOLD_DAYS, p: process.env.PAYOUTS_PAUSED };
  const real = { ...trolley };
  process.env.TROLLEY_ACCESS_KEY = 'ak_test';
  process.env.TROLLEY_SECRET_KEY = 'sk_test';
  process.env.TROLLEY_WEBHOOK_SECRET = 'wh_test';
  process.env.PRIZE_HOLD_DAYS = '0';
  // Trolley stand-in.
  const paid = [];
  const recipients = new Map();
  trolley.createRecipient = async ({ referenceId }) => { const r = { id: `R-${referenceId.slice(-6)}`, status: 'incomplete' }; recipients.set(r.id, r); return r; };
  trolley.getRecipient = async (id) => recipients.get(id) || { id, status: 'incomplete' };
  trolley.payPrize = async (p) => { paid.push(p); return { batchId: `B-${paid.length}`, paymentId: `P-${paid.length}`, status: 'processing' }; };
  trolley.getPayment = async (b, id) => ({ id, status: 'processing' });
  trolley.getBalance = async () => 1000;

  const suffix = `${Date.now() % 1e7}${Math.floor(Math.random() * 100)}`;
  const w = await User.create({ profile: { username: `ApWin${suffix}`, usernameNormalized: `apwin${suffix}`, firstName: 'Wren', lastName: 'Ade', avatarKey: 'green-knight' }, account: { dateOfBirth: '1995-05-10' }, email: `apwin_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants' });
  const wt = signToken(w.id, w.tokenVersion);
  const quest = { _id: new mongoose.Types.ObjectId(), title: `Auto ${suffix}`, prizePool: { currency: 'USD' } };
  const [c] = await prizes.createForResults(quest, { publishedAt: new Date(), winners: [{ user: w._id, ticket: new mongoose.Types.ObjectId(), place: 1, prizeCents: 600 }] });
  await require('../src/utils/ledger').record({ key: `settlement-winner-${quest._id}`, kind: 'settlement.winner', book: 'money', currency: 'USD', lines: [{ account: '5030', debit: 600 }, { account: '2020', credit: 600 }], quest: quest._id, memo: 'test' });

  const mine = await request('GET', '/api/prizes', wt);
  check(mine.status === 200 && mine.data.payout?.provider === 'trolley' && mine.data.payout.ready === false, 'My prizes: payouts by Trolley, not set up yet', mine.data.payout);
  const form = await request('POST', `/api/prizes/${c.id}/claim`, wt, {});
  check(form.status === 409 && form.data.code === 'use_trolley', 'the old bank form is off: no bank or tax numbers stored by CosQuest', form.data);
  const setup = await request('GET', '/api/prizes/payout-setup', wt);
  check(setup.status === 200 && /^https:\/\/widget\.trolley\.com\?/.test(setup.data.url) && /&sign=[a-f0-9]{64}$/.test(setup.data.url), "a signed link to Trolley's form", setup.data);
  const acc = await PayeeAccount.findOne({ user: w._id }).lean();
  check(acc && acc.recipientId, 'a Trolley recipient is made once for the member', acc);

  let out = await autoPayouts.runDue();
  check((await PrizeClaim.findById(c.id).lean()).status === 'awaiting_claim' && !paid.length, 'not set up at Trolley yet: nothing is paid', out);
  // Trolley: the member finished the form, screening verified (signed webhook).
  recipients.set(acc.recipientId, { id: acc.recipientId, status: 'active', complianceStatus: 'verified' });
  const event = JSON.stringify({ model: 'recipient', action: 'updated', body: { recipient: { id: acc.recipientId, status: 'active', complianceStatus: 'verified' } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', 'wh_test').update(`${t}${event}`).digest('hex');
  check((await request('POST', '/api/trolley/webhook', null, event, { 'X-PaymentRails-Signature': `t=${t},v1=${'0'.repeat(64)}` })).status === 401, 'a webhook with a wrong signature is refused', null);
  check((await request('POST', '/api/trolley/webhook', null, event, { 'X-PaymentRails-Signature': `t=${t},v1=${sig}` })).status === 200, "Trolley's signed webhook is accepted", null);
  out = await autoPayouts.runDue();
  let row = await PrizeClaim.findById(c.id).lean();
  check(row.status === 'paying' && paid.length === 1 && paid[0].amountCents === 600 && paid[0].externalId === String(c.id), 'active + verified + 18+: verified, held (0-day hold in tests), sent to Trolley automatically', { status: row.status, out, paid });
  await autoPayouts.runDue();
  check(paid.length === 1, 'never sent twice', paid.length);
  await autoPayouts.paymentUpdate({ id: 'P-1', externalId: String(c.id), status: 'processed' });
  row = await PrizeClaim.findById(c.id).lean();
  const tx = await LedgerTransaction.findOne({ key: `prize-paid-${c.id}` });
  check(row.status === 'paid' && row.paymentRef === 'Trolley P-1', 'Trolley says processed: paid, with its reference (nobody types it)', row);
  check(tx && tx.lines.find((l) => l.account === '1020').credit === 600, 'ledger: Prize paid, Payouts Payable > 1020 Trolley Balance', tx);

  // A failed payment, fixed by the winner, is paid on the next run.
  const [c2] = await prizes.createForResults({ ...quest, _id: new mongoose.Types.ObjectId() }, { publishedAt: new Date(), winners: [{ user: w._id, ticket: new mongoose.Types.ObjectId(), place: 1, prizeCents: 400 }] });
  await autoPayouts.runDue();
  await autoPayouts.paymentUpdate({ id: 'P-2', externalId: String(c2.id), status: 'returned', returnedReason: 'Account closed' });
  check((await PrizeClaim.findById(c2.id).lean()).status === 'payout_failed', 'a returned payment: payout_failed, the winner is told', null);
  await autoPayouts.recipientUpdate({ id: acc.recipientId, status: 'active', complianceStatus: 'verified' });
  await autoPayouts.runDue();
  check((await PrizeClaim.findById(c2.id).lean()).status === 'paying' && paid.length === 3, 'details updated: tried again', paid.length);

  // The pause switch.
  const [c3] = await prizes.createForResults({ ...quest, _id: new mongoose.Types.ObjectId() }, { publishedAt: new Date(), winners: [{ user: w._id, ticket: new mongoose.Types.ObjectId(), place: 1, prizeCents: 300 }] });
  process.env.PAYOUTS_PAUSED = '1';
  await autoPayouts.runDue();
  check((await PrizeClaim.findById(c3.id).lean()).status === 'held' && paid.length === 3, 'PAYOUTS_PAUSED=1: nothing is sent', null);
  const ov = await autoPayouts.overview();
  check(ov.provider === 'trolley' && ov.paused === true && ov.alerts.some((a) => /paused/i.test(a)), 'the admin overview shows the pause', ov);
  delete process.env.PAYOUTS_PAUSED;

  Object.assign(trolley, real);
  for (const [k, v] of [['TROLLEY_ACCESS_KEY', env.a], ['TROLLEY_SECRET_KEY', env.s], ['TROLLEY_WEBHOOK_SECRET', env.w], ['PRIZE_HOLD_DAYS', env.h], ['PAYOUTS_PAUSED', env.p]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  console.log(`\nautomatic payouts: ${ok} passed, ${bad} failed`);
  return { pass: ok, fail: bad };
}

module.exports = { run };
