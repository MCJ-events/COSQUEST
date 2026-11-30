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

  // The connection drops after Trolley started the payment: the same batch is checked, never a second one.
  const oid = () => new mongoose.Types.ObjectId();
  const prizeFor = async (user, cents) => (await prizes.createForResults({ ...quest, _id: oid() }, { publishedAt: new Date(), winners: [{ user, ticket: oid(), place: 1, prizeCents: cents }] }))[0];
  const batches = [];
  const ofClaim = (c) => batches.filter((b) => b.externalId === String(c.id));
  trolley.startBatch = async (id) => { const b = batches.find((x) => x.batchId === id); if (b.started) throw new Error('Batch already started'); b.started = true; };
  trolley.batchPayment = async (id) => { const b = batches.find((x) => x.batchId === id); return { id: b.paymentId, status: b.started ? 'processing' : 'pending' }; };
  trolley.getPayment = async (id) => { const b = batches.find((x) => x.batchId === id); return { id: b.paymentId, status: b.started ? 'processing' : 'pending' }; };
  const backdate = (c) => PrizeClaim.updateOne({ _id: c.id }, { $set: { 'payout.startedAt': new Date(Date.now() - 31 * 60e3) } });
  trolley.payPrize = async ({ externalId, onCreated }) => {
    const b = { batchId: `B-x${batches.length + 1}`, paymentId: `P-x${batches.length + 1}`, externalId: String(externalId), started: false };
    batches.push(b);
    await onCreated?.({ batchId: b.batchId, paymentId: b.paymentId });
    b.started = true; // Trolley started it ...
    throw new Error('socket hang up'); // ... but the answer never arrived
  };
  const c4 = await prizeFor(w._id, 500);
  await autoPayouts.runDue();
  row = await PrizeClaim.findById(c4.id).lean();
  check(row.status === 'paying' && row.payout.unconfirmed === true && row.payout.batchId === ofClaim(c4)[0]?.batchId, "Trolley's answer lost after it had the batch: stays 'sending', batch kept", row.payout);
  await autoPayouts.runDue();
  await autoPayouts.runDue();
  check(ofClaim(c4).length === 1, 'never a second batch for the same prize', ofClaim(c4));
  check((await autoPayouts.overview()).alerts.some((a) => /not confirmed by Trolley/.test(a)), 'the admin overview shows the unconfirmed payout', null);
  await backdate(c4);
  await autoPayouts.runDue();
  row = await PrizeClaim.findById(c4.id).lean();
  check(row.status === 'paying' && row.payout.unconfirmed === false && ofClaim(c4).length === 1, '30 minutes later Trolley is asked about that batch: it started, so it is just waited for', { payout: row.payout, batches: ofClaim(c4) });
  await autoPayouts.paymentUpdate({ id: ofClaim(c4)[0].paymentId, externalId: String(c4.id), status: 'processed' });
  check((await PrizeClaim.findById(c4.id).lean()).status === 'paid' && (await LedgerTransaction.countDocuments({ key: `prize-paid-${c4.id}` })) === 1, 'then paid once, one ledger entry', null);

  // The start never reached Trolley: the same batch is started later, not a new one.
  trolley.payPrize = async ({ externalId, onCreated }) => {
    const b = { batchId: `B-x${batches.length + 1}`, paymentId: `P-x${batches.length + 1}`, externalId: String(externalId), started: false };
    batches.push(b);
    await onCreated?.({ batchId: b.batchId, paymentId: b.paymentId });
    throw new Error('Trolley answered 503'); // the start failed: nothing sent yet
  };
  const c5 = await prizeFor(w._id, 700);
  await autoPayouts.runDue();
  check(ofClaim(c5).length === 1 && !ofClaim(c5)[0].started && (await PrizeClaim.findById(c5.id).lean()).payout.unconfirmed === true, 'start refused: the batch is kept, not started', ofClaim(c5));
  trolley.getBalance = async () => 0;
  check((await autoPayouts.overview()).alerts.some((a) => /Low Trolley balance/.test(a)), 'an empty Trolley balance still shows the low-balance alert for payouts waiting on Trolley', null);
  trolley.getBalance = async () => 1000;
  await backdate(c5);
  await autoPayouts.runDue();
  check(ofClaim(c5).length === 1 && ofClaim(c5)[0].started && (await PrizeClaim.findById(c5.id).lean()).payout.unconfirmed === false, '30 minutes later the same batch is started (still one batch)', ofClaim(c5));

  // Trolley never got the batch: nothing was sent, so the prize goes back in line and is sent once.
  let refuse = true;
  trolley.payPrize = async (p) => { if (refuse) { refuse = false; throw new Error('Trolley answered 503'); } paid.push(p); return { batchId: `B-${paid.length}`, paymentId: `P-${paid.length}`, status: 'processing' }; };
  const c6 = await prizeFor(w._id, 800);
  await autoPayouts.runDue();
  check((await PrizeClaim.findById(c6.id).lean()).status === 'held', 'refused before Trolley had it: back in line', null);
  await autoPayouts.runDue();
  check((await PrizeClaim.findById(c6.id).lean()).status === 'paying' && paid.filter((p) => p.externalId === String(c6.id)).length === 1, 'tried again: sent once', null);

  // More than 200 prizes waiting on winners who haven't finished Trolley's form don't hold up a ready one.
  trolley.payPrize = async (p) => { paid.push(p); return { batchId: `B-${paid.length}`, paymentId: `P-${paid.length}`, status: 'processing' }; };
  const s = await User.create({ profile: { username: `ApStuck${suffix}`, usernameNormalized: `apstuck${suffix}`, firstName: 'Sam', lastName: 'Lee', avatarKey: 'green-knight' }, account: { dateOfBirth: '1990-02-03' }, email: `apstuck_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants' });
  for (let i = 0; i < 205; i++) await prizeFor(s._id, 100);
  const c7 = await prizeFor(w._id, 900);
  await autoPayouts.runDue();
  await autoPayouts.runDue();
  check((await PrizeClaim.findById(c7.id).lean()).status === 'paying', '205 prizes waiting on an unfinished form ahead: the ready winner is still paid within two runs', (await PrizeClaim.findById(c7.id).lean()).status);

  // More than 50 held prizes that can't be paid (an open card dispute) don't hold up a payable one.
  const dUser = await User.create({ profile: { username: `ApDisp${suffix}`, usernameNormalized: `apdisp${suffix}`, firstName: 'Dee', lastName: 'Ray', avatarKey: 'green-knight' }, account: { dateOfBirth: '1991-03-04' }, email: `apdisp_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants' });
  await PayeeAccount.create({ user: dUser._id, recipientId: `R-disp${suffix}`, status: 'active', compliance: 'verified', checkedAt: new Date() });
  recipients.set(`R-disp${suffix}`, { id: `R-disp${suffix}`, status: 'active', complianceStatus: 'verified' });
  process.env.PAYOUTS_PAUSED = '1';
  for (let i = 0; i < 55; i++) await prizeFor(dUser._id, 100);
  await autoPayouts.runDue();
  await require('../src/models/Dispute').create({ stripeDisputeId: `dp_ap_${suffix}`, amount: 500, user: dUser._id, outcome: 'open', reason: 'fraudulent' });
  const c8 = await prizeFor(w._id, 1000);
  await autoPayouts.runDue();
  delete process.env.PAYOUTS_PAUSED;
  await autoPayouts.runDue();
  await autoPayouts.runDue();
  check((await PrizeClaim.findById(c8.id).lean()).status === 'paying', '55 held prizes blocked by a dispute ahead: the payable one is still paid within two runs', (await PrizeClaim.findById(c8.id).lean()).status);
  check(!paid.some((p) => p.recipientId === `R-disp${suffix}`), 'nothing is sent while the dispute is open', null);

  Object.assign(trolley, real);
  for (const [k, v] of [['TROLLEY_ACCESS_KEY', env.a], ['TROLLEY_SECRET_KEY', env.s], ['TROLLEY_WEBHOOK_SECRET', env.w], ['PRIZE_HOLD_DAYS', env.h], ['PAYOUTS_PAUSED', env.p]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  console.log(`\nautomatic payouts: ${ok} passed, ${bad} failed`);
  return { pass: ok, fail: bad };
}

module.exports = { run };
