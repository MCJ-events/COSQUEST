// Automatic prize payouts through Trolley (team decision, 30 Nov 2026).
//   setupLink(user)     Trolley's form for a member (optional after checkout, required to win)
//   status(userId)      { provider, ready, status, compliance }
//   runDue()            every few minutes:
//     1. a winner whose Trolley account is active + screening verified, aged 18+ -> verified
//     2. verified, amount within the payout approval limit (or no limit set) -> held until
//        results + PRIZE_HOLD_DAYS; above the limit an admin requests it (Approvals) as before
//     3. held, hold over, not paused, checks pass -> paid through Trolley (status paying); the
//        batch is saved before it starts, so a lost answer never leads to a second payment
//     4. paying for a while with no news -> ask Trolley about that batch (a lost webhook, or a
//        start Trolley never confirmed: the same batch is started again)
//     Steps 1 and 3 take the prizes they looked at longest ago first, so prizes that can't
//     move yet never hold up the rest.
//   recipientUpdate()   Trolley webhook: account changed (a failed payout retries once fixed)
//   paymentUpdate()     Trolley webhook: paid -> paid (ledger), failed / returned -> payout_failed
//   recordTopUp()       money sent to Trolley: ledger 1020 Trolley Balance / 1010
//   overview()          for Admin > Payouts: paused, balance, what's due, alerts
// Pause switch: PAYOUTS_PAUSED=1 on Render stops every payout (claims still move forward).
const PrizeClaim = require('../models/PrizeClaim');
const PayeeAccount = require('../models/PayeeAccount');
const User = require('../models/User');
const ledger = require('./ledger');
const trolley = require('./trolley');

const DAY = 24 * 3600e3;
const paused = () => process.env.PAYOUTS_PAUSED === '1';
const holdDays = () => (process.env.PRIZE_HOLD_DAYS !== undefined && process.env.PRIZE_HOLD_DAYS !== '' && Number.parseInt(process.env.PRIZE_HOLD_DAYS, 10) >= 0 ? Number.parseInt(process.env.PRIZE_HOLD_DAYS, 10) : 7);
const step = (status, by, note = '') => ({ at: new Date(), status, by: String(by || 'system'), note: String(note).slice(0, 300) });
const label = (c) => `PC-${c.number}`;
const money = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

function fail(status, message, code) {
  throw Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
}

/** Pay only an active recipient whose sanctions screening is verified. */
const payable = (acc) => Boolean(acc && acc.status === 'active' && acc.compliance === 'verified');

async function setupLink(user) {
  if (!trolley.ready()) fail(503, 'Prize payouts are not set up on this server yet.', 'not_configured');
  let acc = await PayeeAccount.findOne({ user: user._id });
  if (!acc) {
    const r = await trolley.createRecipient({ referenceId: String(user._id), email: user.email, firstName: user.profile?.firstName, lastName: user.profile?.lastName });
    const s = trolley.recipientState(r);
    try {
      acc = await PayeeAccount.create({ user: user._id, recipientId: r.id, status: s.status, compliance: s.compliance, checkedAt: new Date() });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      acc = await PayeeAccount.findOne({ user: user._id });
    }
  }
  return { url: trolley.widgetUrl({ email: user.email, referenceId: String(user._id) }), recipientId: acc.recipientId };
}

async function refresh(acc) {
  if (!acc || !trolley.ready()) return acc;
  if (acc.checkedAt && Date.now() - acc.checkedAt.getTime() < 10 * 60e3 && payable(acc)) return acc;
  try {
    const s = trolley.recipientState(await trolley.getRecipient(acc.recipientId));
    return PayeeAccount.findOneAndUpdate({ _id: acc._id }, { $set: { status: s.status, compliance: s.compliance, checkedAt: new Date() } }, { new: true });
  } catch {
    return acc;
  }
}

async function status(userId) {
  if (!trolley.ready()) return { provider: 'manual', ready: false, status: null, compliance: null };
  const acc = await refresh(await PayeeAccount.findOne({ user: userId }));
  return { provider: 'trolley', ready: payable(acc), status: acc?.status || 'not_set_up', compliance: acc?.compliance || null };
}

/** Whole years from the account's date of birth (the 18+ rule). */
function ageOf(user) {
  const dob = user?.account?.dateOfBirth;
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return user?.profile?.age ?? null;
  const born = new Date(`${dob.slice(0, 10)}T00:00:00Z`);
  const now = new Date();
  let years = now.getUTCFullYear() - born.getUTCFullYear();
  if (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate())) years -= 1;
  return years;
}

/** Everything that must be true before money is sent. */
async function checksFor(claim) {
  const user = await User.findById(claim.user).select('account.dateOfBirth profile.age').lean();
  const age = ageOf(user);
  if (age === null || age < 18) return { ok: false, why: 'the winner must be 18 or over (date of birth)' };
  const acc = await refresh(await PayeeAccount.findOne({ user: claim.user }));
  if (!payable(acc)) return { ok: false, why: 'Trolley account not active and verified yet' };
  const Dispute = require('../models/Dispute');
  if (await Dispute.exists({ user: claim.user, outcome: 'open' })) return { ok: false, why: 'an open card dispute' };
  return { ok: true, acc };
}

async function runDue() {
  if (!trolley.ready()) return { skipped: 'trolley_not_configured' };
  const out = { verified: 0, held: 0, paying: 0, refreshed: 0, errors: 0 };
  // 1. winners ready at Trolley -> verified. The prizes looked at longest ago come first, so
  //    winners who haven't finished Trolley's form never hold up the ones who have.
  for (const c of await PrizeClaim.find({ status: { $in: ['awaiting_claim', 'submitted'] }, claimDeadline: { $gt: new Date() } }).sort({ 'payout.checkedAt': 1, _id: 1 }).limit(200).lean()) {
    const check = await checksFor(c);
    if (!check.ok) {
      await PrizeClaim.updateOne({ _id: c._id, status: c.status }, { $set: { 'payout.checkedAt': new Date() } });
      continue;
    }
    const r = await PrizeClaim.updateOne({ _id: c._id, status: c.status }, { $set: { status: 'verified', verifiedAt: new Date(), 'tax.status': 'verified' }, $push: { history: step('verified', 'system', 'Trolley account active and verified, 18+') } });
    out.verified += r.modifiedCount;
  }
  // 2. verified -> held (within the payout approval limit, or no limit set)
  // Prizes above the limit wait for an admin (Approvals) and are left out of the query, so they
  // never fill the batch.
  const limit = (await require('./paymentSettings').current()).payoutApprovalLimitCents;
  const withinLimit = limit !== null && limit !== undefined ? { amountCents: { $lte: limit } } : {};
  for (const c of await PrizeClaim.find({ status: 'verified', approval: null, ...withinLimit }).sort({ _id: 1 }).limit(200).lean()) {
    const holdUntil = new Date(Math.max(Date.now(), new Date(c.resultsPublishedAt).getTime() + holdDays() * DAY));
    const r = await PrizeClaim.updateOne({ _id: c._id, status: 'verified' }, { $set: { status: 'held', holdUntil }, $push: { history: step('held', 'system', `automatic (within the payout limit); until ${holdUntil.toISOString().slice(0, 10)}`) } });
    if (r.modifiedCount) {
      out.held += 1;
      require('./notifyPrize').approved({ ...c, holdUntil }).catch(() => {});
    }
  }
  // 3. held, hold over -> pay through Trolley (the prizes looked at longest ago first, so ones
  //    that can't be paid yet, e.g. an open card dispute, never hold up the rest)
  if (!paused()) {
    for (const c of await PrizeClaim.find({ status: 'held', holdUntil: { $lte: new Date() } }).sort({ 'payout.checkedAt': 1, holdUntil: 1 }).limit(50).lean()) {
      const check = await checksFor(c);
      if (!check.ok) {
        await PrizeClaim.updateOne({ _id: c._id, status: 'held' }, { $set: { 'payout.lastError': check.why, 'payout.checkedAt': new Date() } });
        continue;
      }
      const claimed = await PrizeClaim.findOneAndUpdate(
        { _id: c._id, status: 'held' },
        { $set: { status: 'paying', 'payout.provider': 'trolley', 'payout.startedAt': new Date(), 'payout.checkedAt': new Date(), 'payout.lastError': null, 'payout.batchId': null, 'payout.paymentId': null, 'payout.unconfirmed': false }, $push: { history: step('paying', 'system', 'sent to Trolley') } },
        { new: true }
      );
      if (!claimed) continue;
      try {
        // The batch is saved the moment Trolley has it, before it is started.
        const saveBatch = (b) => PrizeClaim.updateOne({ _id: c._id, status: 'paying' }, { $set: { 'payout.batchId': b.batchId, 'payout.paymentId': b.paymentId || null } });
        const p = await trolley.payPrize({ recipientId: check.acc.recipientId, amountCents: c.amountCents, currency: c.currency || 'USD', externalId: String(c._id), memo: `CosQuest prize ${label(c)}`, onCreated: saveBatch });
        await PrizeClaim.updateOne({ _id: c._id }, { $set: { 'payout.batchId': p.batchId, 'payout.paymentId': p.paymentId } });
        out.paying += 1;
      } catch (error) {
        out.errors += 1;
        const why = String(error.message).slice(0, 200);
        const now = await PrizeClaim.findById(c._id).select('status payout').lean();
        if (now?.status === 'paying' && now.payout?.batchId) {
          // Trolley has the batch and may already have started it (the answer was lost): never
          // make a second one. Step 4 asks Trolley about this same batch and starts it if needed.
          await PrizeClaim.updateOne({ _id: c._id, status: 'paying' }, { $set: { 'payout.unconfirmed': true, 'payout.lastError': `not confirmed by Trolley: ${why}` }, $push: { history: step('paying', 'system', `Trolley did not confirm (${why}); the same payment is checked again, never sent twice`) } });
        } else {
          // Trolley never got the batch: nothing was sent, so it goes back in line.
          await PrizeClaim.updateOne({ _id: c._id, status: 'paying' }, { $set: { status: 'held', 'payout.lastError': why }, $push: { history: step('held', 'system', `Trolley refused: ${why}; will retry`) } });
        }
      }
    }
  }
  // 4. paying for 30+ minutes with no news: ask Trolley about that batch (a webhook may have
  //    been lost). A batch whose start Trolley never confirmed is started again: the same batch,
  //    so never a second payment. Each prize is then checked again 30 minutes later.
  const STARTED = ['processing', ...PAID, ...FAILED];
  for (const c of await PrizeClaim.find({ status: 'paying', 'payout.batchId': { $ne: null }, 'payout.startedAt': { $lte: new Date(Date.now() - 30 * 60e3) } }).sort({ 'payout.startedAt': 1 }).limit(50).lean()) {
    try {
      if (c.payout.unconfirmed) {
        if (paused()) continue;
        await trolley.startBatch(c.payout.batchId).catch(() => {}); // refused if it already started
      }
      const p = c.payout.paymentId ? await trolley.getPayment(c.payout.batchId, c.payout.paymentId) : await trolley.batchPayment(c.payout.batchId);
      if (!p?.id) throw new Error('Trolley has no payment in this batch');
      const st = String(p.status || '').toLowerCase();
      if (PAID.includes(st) || FAILED.includes(st)) {
        await paymentUpdate({ id: p.id, externalId: String(c._id), status: p.status, returnedReason: p.returnedReason || p.failureReason });
      } else {
        const started = STARTED.includes(st);
        await PrizeClaim.updateOne({ _id: c._id, status: 'paying' }, { $set: { 'payout.paymentId': p.id, 'payout.startedAt': new Date(), ...(started && c.payout.unconfirmed ? { 'payout.unconfirmed': false, 'payout.lastError': null } : {}) } });
      }
      out.refreshed += 1;
    } catch {
      out.errors += 1;
    }
  }
  return out;
}

/** Trolley: a recipient changed. Update it; failed payouts for that member try again. */
async function recipientUpdate(r) {
  if (!r?.id) return null;
  const s = trolley.recipientState(r);
  const acc = await PayeeAccount.findOneAndUpdate({ recipientId: r.id }, { $set: { status: s.status, compliance: s.compliance, checkedAt: new Date() } }, { new: true });
  if (acc && payable(acc)) {
    await PrizeClaim.updateMany({ user: acc.user, status: 'payout_failed' }, { $set: { status: 'held' }, $push: { history: step('held', 'system', 'payout details updated: trying again') } });
  }
  return acc;
}

const PAID = ['processed', 'completed', 'paid'];
const FAILED = ['failed', 'returned', 'cancelled', 'canceled'];

/** Trolley: a payment changed. Paid -> paid + ledger; failed -> payout_failed (the winner is told). */
async function paymentUpdate(p) {
  const st = String(p?.status || '').toLowerCase();
  const filter = p?.externalId && /^[a-f0-9]{24}$/i.test(String(p.externalId)) ? { _id: p.externalId } : { 'payout.paymentId': p?.id };
  if (PAID.includes(st)) {
    const c = await PrizeClaim.findOneAndUpdate({ ...filter, status: 'paying' }, { $set: { status: 'paid', paidAt: new Date(), paymentRef: `Trolley ${p.id}` }, $push: { history: step('paid', 'trolley', `payment ${p.id}`) } }, { new: true });
    if (!c) return null;
    await ledger.record({
      key: `prize-paid-${c._id}`,
      kind: 'prize.paid',
      book: 'money',
      currency: c.currency || 'USD',
      lines: [{ account: ledger.ACCOUNTS.payoutsPayable, debit: c.amountCents }, { account: '1020', credit: c.amountCents }],
      user: c.user,
      quest: c.quest,
      processorRef: `Trolley ${p.id}`,
      memo: `${label(c)}: prize paid by Trolley (payment ${p.id})`,
    });
    require('./notifyPrize').paid(c).catch(() => {});
    return c;
  }
  if (FAILED.includes(st)) {
    const why = String(p.returnedReason || p.failureReason || st).slice(0, 200);
    const c = await PrizeClaim.findOneAndUpdate({ ...filter, status: 'paying' }, { $set: { status: 'payout_failed', 'payout.lastError': why }, $push: { history: step('payout_failed', 'trolley', why) } }, { new: true });
    if (c) {
      require('../models/notificationModel').createForUser(c.user, `We couldn't send your ${money(c.amountCents)} prize (${label(c)}): ${why}. Please check your payout details in My prizes.`, { type: 'system', link: '/prizes' }).catch(() => {});
    }
    return c;
  }
  return null;
}

/** Money sent to Trolley to fund prizes (ledger 1020 Trolley Balance / 1010). */
async function recordTopUp(admin, { amountCents, reference }) {
  const cents = Number(amountCents);
  if (!Number.isInteger(cents) || cents < 100) fail(400, 'The amount is in cents, at least 100 ($1.00).', 'bad_amount');
  const ref = String(reference || '').trim();
  if (ref.length < 3) fail(400, 'The transfer reference is required.', 'reference_required');
  return ledger.record({
    key: `trolley-topup-${ref.slice(0, 60)}`,
    kind: 'trolley.topup',
    book: 'money',
    currency: 'USD',
    lines: [{ account: '1020', debit: cents }, { account: ledger.ACCOUNTS.stripeClearing, credit: cents }],
    processorRef: ref.slice(0, 80),
    memo: `Money sent to Trolley for prizes (${ref.slice(0, 80)})`,
    createdBy: admin._id,
  });
}

async function overview() {
  const ready = trolley.ready();
  const due = await PrizeClaim.aggregate([{ $match: { status: { $in: ['verified', 'held', 'paying'] } } }, { $group: { _id: '$status', cents: { $sum: '$amountCents' }, count: { $sum: 1 } } }]);
  const byStatus = Object.fromEntries(due.map((d) => [d._id, { cents: d.cents, count: d.count }]));
  // Due within a week, plus payouts Trolley hasn't confirmed (often waiting for money in Trolley).
  const weekCents = await PrizeClaim.aggregate([{ $match: { $or: [{ status: { $in: ['held', 'verified'] }, $or: [{ holdUntil: null }, { holdUntil: { $lte: new Date(Date.now() + 7 * DAY) } }] }, { status: 'paying', 'payout.unconfirmed': true }] } }, { $group: { _id: null, cents: { $sum: '$amountCents' } } }]);
  let balanceCents = null;
  if (ready) balanceCents = await trolley.getBalance().catch(() => null);
  const failed = await PrizeClaim.countDocuments({ status: 'payout_failed' });
  const stuck = await PrizeClaim.countDocuments({ status: 'held', holdUntil: { $lte: new Date(Date.now() - DAY) } });
  const unconfirmed = await PrizeClaim.countDocuments({ status: 'paying', 'payout.unconfirmed': true });
  const needed = weekCents[0]?.cents || 0;
  const alerts = [];
  if (!ready) alerts.push('Trolley is not set up (TROLLEY_ACCESS_KEY, TROLLEY_SECRET_KEY): prizes use the manual claim form.');
  if (paused()) alerts.push('Payouts are paused (PAYOUTS_PAUSED=1).');
  if (ready && balanceCents !== null && balanceCents < needed) alerts.push(`Low Trolley balance: ${money(balanceCents)} for ${money(needed)} of prizes due within a week.`);
  if (failed) alerts.push(`${failed} payout(s) failed: the winners were asked to fix their details.`);
  if (stuck) alerts.push(`${stuck} prize(s) past their hold and not paid (see why on each prize).`);
  if (unconfirmed) alerts.push(`${unconfirmed} payout(s) not confirmed by Trolley yet: the same payment is checked every 30 minutes and never sent twice (often a low Trolley balance).`);
  return { provider: ready ? 'trolley' : 'manual', paused: paused(), balanceCents, dueWithinWeekCents: needed, byStatus, alerts };
}

module.exports = { setupLink, status, runDue, recipientUpdate, paymentUpdate, recordTopUp, overview, payable, checksFor };
