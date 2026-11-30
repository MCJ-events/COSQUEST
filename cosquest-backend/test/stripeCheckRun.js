// The daily Stripe check, end to end (simulation report, 28 Nov 2026: "ran on 86
// simulated days, 0 passed, 86 could not compare": the Stripe stand-in had no
// balance report). Here the stand-in has one, shaped like Stripe's
// (balanceTransactions.list, iterated with for await, source.payment_intent),
// so the whole run is exercised: Stripe's day read, the ledger read, the
// comparison, the saved result, the admin screen, and the job's choice of day
// (a day that could not be compared is tried again). The same run against
// Stripe's TEST mode: scripts/stripeCheckProof.js.
const LedgerTransaction = require('../src/models/LedgerTransaction');
const StripeReconciliation = require('../src/models/StripeReconciliation');
const User = require('../src/models/User');
const ledger = require('../src/utils/ledger');
const payments = require('../src/utils/stripe');
const reconcile = require('../src/utils/stripeReconcile');
const { signToken } = require('../src/utils/token');

async function run(baseUrl) {
  let ok = 0;
  let bad = 0;
  const check = (cond, name, value) => {
    if (cond) { ok += 1; console.log(`  ok  - ${name}`); }
    else { bad += 1; console.log(`FAIL - ${name}`, JSON.stringify(value)?.slice(0, 1500)); }
  };
  async function request(method, path, token, body) {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  }
  const fake = payments._fake();
  const suffix = `${Date.now() % 1e7}${Math.floor(Math.random() * 100)}`;
  // Stripe's standard US card fee: 2.9% + 30c.
  fake._feeFor = (cents) => Math.round(cents * 0.029) + 30;

  // A day of its own in the past, so payments made by other suites today never mix in.
  const DAY = '2020-01-15';
  const at = new Date(`${DAY}T15:00:00Z`);
  async function paid(cents) {
    const s = await fake.checkout.sessions.create({ line_items: [{ price_data: { unit_amount: cents, currency: 'usd' }, quantity: 1 }], metadata: {} });
    fake._pay(s.id);
    const bt = fake._balance[fake._balance.length - 1];
    bt.created = Math.floor(at.getTime() / 1000);
    return { pi: s.payment_intent, fee: bt.fee };
  }
  async function sale(kind, pi, cents) {
    const key = `scr-${suffix}-${kind}-${pi}`;
    await ledger.record({ key, kind, book: 'money', currency: 'USD', lines: [{ account: ledger.ACCOUNTS.stripeClearing, debit: cents }, { account: kind === 'ticket.sale' ? ledger.ACCOUNTS.questPool('5f0000000000000000000001') : ledger.ACCOUNTS.costcoinSales, credit: cents }], processorRef: pi, memo: 'stripe check test sale' });
    await LedgerTransaction.collection.updateOne({ key }, { $set: { createdAt: at } });
  }
  async function fee(pi, cents) {
    const key = `scr-${suffix}-fee-${pi}`;
    await ledger.record({ key, kind: 'stripe.fee', book: 'money', currency: 'USD', lines: [{ account: ledger.ACCOUNTS.stripeFees, debit: cents }, { account: ledger.ACCOUNTS.stripeClearing, credit: cents }], processorRef: pi, memo: 'stripe check test fee' });
    await LedgerTransaction.collection.updateOne({ key }, { $set: { createdAt: at } });
  }

  console.log('\n--- a day where the books match Stripe ---');
  const ticket = await paid(1500);
  const coins = await paid(400);
  await sale('ticket.sale', ticket.pi, 1500);
  await fee(ticket.pi, ticket.fee);
  await sale('costcoin.purchase', coins.pi, 400);
  await fee(coins.pi, coins.fee);
  const good = await reconcile.run(DAY);
  check(good && !good.error, 'the check reads Stripe\'s balance report (it no longer "could not compare")', good);
  check(good.ok && good.problems.length === 0, 'books match Stripe: PASS', good.problems);
  check(good.totals.stripe.payments === 2 && good.totals.stripe.received === 1900 && good.totals.stripe.fees === ticket.fee + coins.fee && good.totals.ledger.received === 1900, 'Stripe\'s totals beside ours: 2 payments, $19.00 received, fees $' + ((ticket.fee + coins.fee) / 100).toFixed(2), good.totals);
  const saved = await StripeReconciliation.findOne({ day: DAY }).lean();
  check(saved && saved.ok === true && saved.error === null, 'the result is saved for Admin > Ledger > Stripe check', saved);

  console.log('\n--- a day where they do not ---');
  const DAY2 = '2020-01-14';
  const at2 = new Date(`${DAY2}T12:00:00Z`);
  const p2 = async (cents) => {
    const s = await fake.checkout.sessions.create({ line_items: [{ price_data: { unit_amount: cents, currency: 'usd' }, quantity: 1 }], metadata: {} });
    fake._pay(s.id);
    const bt = fake._balance[fake._balance.length - 1];
    bt.created = Math.floor(at2.getTime() / 1000);
    return { pi: s.payment_intent, fee: bt.fee };
  };
  const setDay = async (key) => LedgerTransaction.collection.updateOne({ key }, { $set: { createdAt: at2 } });
  const lost = await p2(1000); // paid in Stripe, never written in the books
  const wrong = await p2(2500); // written with the wrong amount
  const nofee = await p2(800); // the fee never written
  await ledger.record({ key: `scr2-${suffix}-wrong`, kind: 'ticket.sale', book: 'money', currency: 'USD', lines: [{ account: ledger.ACCOUNTS.stripeClearing, debit: 2000 }, { account: ledger.ACCOUNTS.questPool('5f0000000000000000000002'), credit: 2000 }], processorRef: wrong.pi, memo: 'wrong amount' });
  await setDay(`scr2-${suffix}-wrong`);
  await ledger.record({ key: `scr2-${suffix}-wrongfee`, kind: 'stripe.fee', book: 'money', currency: 'USD', lines: [{ account: ledger.ACCOUNTS.stripeFees, debit: wrong.fee }, { account: ledger.ACCOUNTS.stripeClearing, credit: wrong.fee }], processorRef: wrong.pi, memo: 'fee' });
  await ledger.record({ key: `scr2-${suffix}-nofee`, kind: 'ticket.sale', book: 'money', currency: 'USD', lines: [{ account: ledger.ACCOUNTS.stripeClearing, debit: 800 }, { account: ledger.ACCOUNTS.questPool('5f0000000000000000000002'), credit: 800 }], processorRef: nofee.pi, memo: 'no fee' });
  await setDay(`scr2-${suffix}-nofee`);
  await ledger.record({ key: `scr2-${suffix}-ghost`, kind: 'costcoin.purchase', book: 'money', currency: 'USD', lines: [{ account: ledger.ACCOUNTS.stripeClearing, debit: 999 }, { account: ledger.ACCOUNTS.costcoinSales, credit: 999 }], processorRef: `pi_ghost_${suffix}`, memo: 'never paid' });
  await setDay(`scr2-${suffix}-ghost`);
  const badDay = await reconcile.run(DAY2);
  const kinds = (k) => badDay.problems.filter((p) => p.kind === k).map((p) => p.ref);
  check(!badDay.ok && !badDay.error, 'books differ from Stripe: FAIL (and it says why)', badDay);
  check(kinds('missing_in_ledger').includes(lost.pi), 'a Stripe payment missing from the books is found', badDay.problems);
  check(kinds('amount_differs').includes(wrong.pi), 'a sale written with the wrong amount is found ($25.00 in Stripe, $20.00 in the books)', badDay.problems);
  check(kinds('fee_missing').includes(nofee.pi), 'a Stripe fee missing from the books is found', badDay.problems);
  check(kinds('not_paid_in_stripe').includes(`pi_ghost_${suffix}`), 'a sale in the books that Stripe never received is found', badDay.problems);

  console.log('\n--- the admin screen ---');
  const admin = await User.create({ profile: { username: `ScrA${suffix}`, usernameNormalized: `scra${suffix}`, firstName: 'A', avatarKey: 'green-knight' }, email: `scra_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants', platformRole: 'admin', adminSince: new Date() });
  const a = (await request('POST', '/api/admin/auth/exchange', signToken(admin.id, admin.tokenVersion))).data.token;
  const rerun = await request('POST', '/api/admin/ledger/stripe-check/run', a, { day: DAY });
  check(rerun.status === 200 && rerun.data.ok === true && rerun.data.day === DAY, 'an admin can run a day again from Admin > Ledger', rerun.data);

  console.log('\n--- the job picks the right day ---');
  // "now" = 16 Jan 2020 03:00 UTC: the last 3 days are 13, 14 (problems found, so compared) and 15 (passed).
  await StripeReconciliation.updateOne({ day: '2020-01-13' }, { $set: { ok: true, error: null, ranAt: new Date() } }, { upsert: true });
  check((await reconcile.dueDay(new Date('2020-01-16T01:30:00Z'))) === null, 'before 02:00 UTC nothing runs', null);
  check((await reconcile.dueDay(new Date('2020-01-16T03:00:00Z'))) === null, 'every recent day compared: nothing due (a day with problems is not re-run, it is an alert)', null);
  // Stripe unreachable for a day: "could not compare" is saved, and the job tries it again.
  const realList = fake.balanceTransactions.list;
  fake.balanceTransactions.list = () => { throw Object.assign(new Error('Stripe unreachable (test)'), { type: 'StripeConnectionError' }); };
  const down = await reconcile.run(DAY);
  fake.balanceTransactions.list = realList;
  check(down.ok === false && /unreachable/.test(down.error || ''), 'Stripe unreachable: saved as "could not compare", with the reason', down);
  check((await reconcile.dueDay(new Date('2020-01-16T03:00:00Z'))) === DAY, 'a day that could not be compared is tried again by the job (it used to be skipped for ever)', null);
  reconcile._resetThrottle();
  const retried = await reconcile.runDue(new Date('2020-01-16T03:00:00Z'));
  check(retried && retried.day === DAY && retried.ok === true, 'the job re-runs it and it passes once Stripe answers', retried);
  check((await reconcile.dueDay(new Date('2020-01-16T03:00:00Z'))) === null, 'then nothing is due', null);
  // A night the server was down: the job catches up on the missed day.
  await StripeReconciliation.deleteOne({ day: '2020-01-13' });
  check((await reconcile.dueDay(new Date('2020-01-16T03:00:00Z'))) === '2020-01-13', 'a missed night (server down) is caught up, up to 3 days back', null);
  await StripeReconciliation.updateOne({ day: '2020-01-13' }, { $set: { ok: true, error: null } }, { upsert: true });

  fake._feeFor = null;
  console.log(`\nstripe check run: ${ok} passed, ${bad} failed`);
  return { pass: ok, fail: bad };
}

module.exports = { run };
