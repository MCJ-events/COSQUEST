#!/usr/bin/env node
/**
 * Proof that the daily Stripe check works against Stripe itself (TEST MODE ONLY).
 *
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/stripeCheckProof.js [--out proof.json] [--keep]
 *   node scripts/stripeCheckProof.js --offline        (no key: the built-in Stripe stand-in, same steps)
 *
 * What it does, in a throwaway in-memory database (never the real one):
 *   1. Makes two real test-mode payments on Stripe (card pm_card_visa: $15.00 and $4.00)
 *      and reads Stripe's real fee for each.
 *   2. Writes them in the ledger the way the server does (sale + Stripe fee).
 *   3. Runs the daily check (src/utils/stripeReconcile.js run()) for today: it reads
 *      Stripe's balance transactions for the day and compares them with the ledger.
 *      Expected: both payments match (amount and fee), no problem about them.
 *   4. Breaks the books on purpose and runs it again. Expected, each one found:
 *      a sale with the wrong amount, a missing fee, a sale Stripe never received.
 *   5. Refunds the two test payments (unless --keep).
 * Prints what was checked and the result; --out also writes it as JSON (no keys in it).
 *
 * Safety: refuses anything but a test key (sk_test_ / rk_test_). Never prints the key.
 */
const path = require('path');

const args = process.argv.slice(2);
const offline = args.includes('--offline');
const keep = args.includes('--keep');
const outIdx = args.indexOf('--out');
const outFile = outIdx >= 0 ? args[outIdx + 1] : null;

function refuse(message) {
  console.error(`stripe-check-proof: ${message}`);
  process.exit(2);
}

const key = String(process.env.STRIPE_SECRET_KEY || '');
if (offline) {
  process.env.NODE_ENV = 'test';
  process.env.STRIPE_SECRET_KEY = '';
} else {
  if (!key) refuse('set STRIPE_SECRET_KEY to a Stripe TEST key (sk_test_...), or run with --offline.');
  if (!/^(sk|rk)_test_/.test(key)) refuse('this only runs with a Stripe TEST key (sk_test_ or rk_test_). Live keys are refused.');
  // The check only needs the API key; the webhook secret is not used here.
  if (!process.env.STRIPE_WEBHOOK_SECRET) process.env.STRIPE_WEBHOOK_SECRET = 'whsec_not_used_by_this_script';
  if (process.env.NODE_ENV === 'test') process.env.NODE_ENV = 'development';
}

async function main() {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const mongoose = require('mongoose');
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const root = path.join(__dirname, '..');
  const LedgerTransaction = require(path.join(root, 'src/models/LedgerTransaction'));
  const ledger = require(path.join(root, 'src/utils/ledger'));
  const payments = require(path.join(root, 'src/utils/stripe'));
  const reconcile = require(path.join(root, 'src/utils/stripeReconcile'));
  const stripe = payments.stripe();
  const fake = payments._fake();
  if (fake) fake._feeFor = (cents) => Math.round(cents * 0.029) + 30;
  const tag = `proof-${Date.now()}`;
  const report = { mode: offline ? 'offline (built-in Stripe stand-in)' : 'Stripe test mode', ranAt: new Date().toISOString(), steps: [] };
  const step = (name, pass, detail) => {
    report.steps.push({ name, pass, detail });
    console.log(`${pass ? '  PASS' : '  FAIL'}  ${name}${detail ? `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  };

  try {
    console.log(`Daily Stripe check proof (${report.mode})\n`);
    // 1. Two payments.
    async function pay(cents, label) {
      const pi = await stripe.paymentIntents.create(
        { amount: cents, currency: 'usd', payment_method: 'pm_card_visa', confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: 'never' }, description: `CosQuest daily Stripe check proof (${label})`, metadata: { cosquest_proof: tag } },
        { idempotencyKey: `${tag}-${label}` }
      );
      if (fake) fake._payIntent(pi.id);
      let fee = null;
      for (let i = 0; i < 10 && fee === null; i += 1) {
        if (fake) { fee = fake._balance.find((b) => b.source?.payment_intent === pi.id)?.fee ?? null; break; }
        const full = await stripe.paymentIntents.retrieve(pi.id, { expand: ['latest_charge.balance_transaction'] });
        const bt = full.latest_charge?.balance_transaction;
        if (bt && typeof bt === 'object') fee = bt.fee;
        else await new Promise((r) => setTimeout(r, 1000));
      }
      return { id: pi.id, cents, fee, status: fake ? 'succeeded' : pi.status };
    }
    const ticket = await pay(1500, 'ticket');
    const coins = await pay(400, 'coscoin');
    step('Two test payments made on Stripe', ticket.status === 'succeeded' && coins.status === 'succeeded', { payments: [ticket, coins].map((p) => ({ paymentIntent: p.id, cents: p.cents, stripeFeeCents: p.fee })) });

    // 2. The ledger, as the server writes it.
    const write = (k, kind, pi, debitAccount, creditAccount, cents, memo) => ledger.record({ key: `${tag}-${k}`, kind, book: 'money', currency: 'USD', lines: [{ account: debitAccount, debit: cents }, { account: creditAccount, credit: cents }], processorRef: pi, memo });
    await write('sale-ticket', 'ticket.sale', ticket.id, ledger.ACCOUNTS.stripeClearing, ledger.ACCOUNTS.questPool('5f00000000000000000000aa'), ticket.cents, 'proof: ticket sale');
    await write('fee-ticket', 'stripe.fee', ticket.id, ledger.ACCOUNTS.stripeFees, ledger.ACCOUNTS.stripeClearing, ticket.fee, 'proof: Stripe fee');
    await write('sale-coins', 'costcoin.purchase', coins.id, ledger.ACCOUNTS.stripeClearing, ledger.ACCOUNTS.costcoinSales, coins.cents, 'proof: CosCoin purchase');
    await write('fee-coins', 'stripe.fee', coins.id, ledger.ACCOUNTS.stripeFees, ledger.ACCOUNTS.stripeClearing, coins.fee, 'proof: Stripe fee');

    // 3. The check, as the background job runs it.
    const day = reconcile.dayKey(new Date());
    const ours = new Set([ticket.id, coins.id]);
    const first = await reconcile.run(day);
    const aboutOurs = first.problems.filter((p) => ours.has(p.ref));
    const others = first.problems.filter((p) => !ours.has(p.ref));
    step(`The check read Stripe's balance transactions for ${day}`, !first.error, first.error || { stripeTotals: first.totals.stripe });
    step('Both payments match the ledger (amount and Stripe fee)', !first.error && aboutOurs.length === 0, aboutOurs.length ? aboutOurs : `${first.totals.stripe?.payments} payment(s) on the account today; ours: 2 matched`);
    if (others.length) step('Other payments on this Stripe test account today are not in this throwaway ledger (expected: reported, not ours)', true, `${others.length} (e.g. ${others.slice(0, 3).map((p) => p.kind).join(', ')})`);

    // 4. Break the books on purpose (throwaway database).
    await LedgerTransaction.collection.deleteOne({ key: `${tag}-fee-coins` });
    await write('sale-ticket-extra', 'ticket.sale', ticket.id, ledger.ACCOUNTS.stripeClearing, ledger.ACCOUNTS.questPool('5f00000000000000000000aa'), 100, 'proof: wrong amount on purpose');
    await write('sale-ghost', 'costcoin.purchase', `pi_${tag.replace(/-/g, '_')}_never_paid`, ledger.ACCOUNTS.stripeClearing, ledger.ACCOUNTS.costcoinSales, 999, 'proof: a sale Stripe never received');
    const second = await reconcile.run(day);
    const found = (kind, ref) => second.problems.some((p) => p.kind === kind && (!ref || p.ref === ref));
    step('Broken books: the wrong amount is found ($16.00 in the ledger, $15.00 in Stripe)', found('amount_differs', ticket.id), second.problems.filter((p) => p.ref === ticket.id));
    step('Broken books: the missing Stripe fee is found', found('fee_missing', coins.id), second.problems.filter((p) => p.ref === coins.id));
    step('Broken books: the sale Stripe never received is found', found('not_paid_in_stripe'), second.problems.filter((p) => p.kind === 'not_paid_in_stripe'));
    step('The check fails the day and says why (an ALERT in the logs, a red day in Admin > Ledger > Stripe check)', second.ok === false, `${second.problems.length} problem(s)`);

    // 5. Tidy up the test account.
    if (!keep && !fake) {
      for (const p of [ticket, coins]) await stripe.refunds.create({ payment_intent: p.id, metadata: { cosquest_proof: tag } }, { idempotencyKey: `${tag}-refund-${p.id}` });
      report.refunded = true;
    }
    report.ok = report.steps.every((s) => s.pass);
    console.log(`\n${report.ok ? 'PROVEN' : 'NOT PROVEN'}: the daily Stripe check ${report.ok ? 'reads Stripe and catches each kind of mismatch' : 'did not behave as expected (see above)'}.`);
    if (outFile) {
      require('fs').writeFileSync(outFile, JSON.stringify(report, null, 2));
      console.log(`Written to ${outFile}`);
    }
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
  process.exit(report.ok ? 0 : 1);
}

main().catch((error) => {
  // Stripe errors can echo request details; print the message only.
  console.error(`stripe-check-proof: ${error.type || 'error'}: ${error.message}`);
  process.exit(1);
});
