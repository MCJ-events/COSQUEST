// Walkthrough Test 13 (simulation report, 28 Nov 2026): results published the way
// the website's "Publish results" button does it (PUT the places, then publish)
// must keep the winners' verified points, and lock them, exactly like results
// published straight from the ranking draft.
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Quest = require('../src/models/Quest');
const Ticket = require('../src/models/Ticket');
const PrizeClaim = require('../src/models/PrizeClaim');
const QuestResult = require('../src/models/QuestResult');
const ledger = require('../src/utils/ledger');
const { signToken } = require('../src/utils/token');

async function run(baseUrl) {
  let ok = 0;
  let bad = 0;
  const check = (cond, name, value) => {
    if (cond) { ok += 1; console.log(`  ok  - ${name}`); }
    else { bad += 1; console.log(`FAIL - ${name}`, JSON.stringify(value)?.slice(0, 1200)); }
  };
  async function request(method, path, token, body, headers = {}) {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  }

  const env = { key: process.env.GAME_REWARDS_KEY };
  process.env.GAME_REWARDS_KEY = 'test-game-key-lock';
  const game = { 'x-game-key': 'test-game-key-lock' };
  const suffix = `${Date.now() % 1e7}${Math.floor(Math.random() * 100)}`;
  const admin = await User.create({ profile: { username: `LkA${suffix}`, usernameNormalized: `lka${suffix}`, firstName: 'A', avatarKey: 'green-knight' }, email: `lka_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants', platformRole: 'admin', adminSince: new Date() });
  const a = (await request('POST', '/api/admin/auth/exchange', signToken(admin.id, admin.tokenVersion))).data.token;

  async function questWithScores(label, format) {
    const players = [];
    for (const n of ['Mia', 'Pete']) players.push(await User.create({ profile: { username: `Lk${label}${n}${suffix}`, usernameNormalized: `lk${label.toLowerCase()}${n.toLowerCase()}${suffix}`, firstName: n, avatarKey: 'green-knight' }, email: `lk${label.toLowerCase()}${n.toLowerCase()}_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants' }));
    const quest = await Quest.create({ title: `${label} ${suffix}`, slug: `lock-${label.toLowerCase()}-${suffix}`, kind: 'event', format, placeLabel: format === 'virtual' ? 'Online' : 'Venue', status: 'upcoming', isPublished: true, startsAt: new Date(Date.now() - 5 * 3600e3), endsAt: new Date(Date.now() - 3600e3), entryFee: { amount: 5, currency: 'USD' }, prizePool: { amount: 10, currency: 'USD' }, prizeSplitPct: [60, 40], maxParticipants: 10, scoring: { rules: 'Points per checkpoint; finishing bonus.', tieBreak: 'earliest_completion', version: 1 }, location: { name: 'Venue', address: '1 Main St', lat: 40.7, lng: -74 } });
    const tickets = [];
    for (const p of players) {
      tickets.push(await Ticket.create({ code: `LK-${label}-${suffix}-${p.profile.firstName}`, order: new mongoose.Types.ObjectId(), user: p._id, quest: quest._id, ticketType: new mongoose.Types.ObjectId(), status: format === 'virtual' ? 'valid' : 'checked_in' }));
      await ledger.record({ key: `lk-entry-${label}-${suffix}-${p._id}`, kind: 'quest.entry', book: 'money', currency: 'USD', lines: [{ account: '1010', debit: 500 }, { account: ledger.ACCOUNTS.questPool(quest._id), credit: 500 }], quest: quest._id, user: p._id, memo: 'test entry' });
    }
    await request('POST', `/api/quests/${quest._id}/scores`, null, { userId: players[0].id, points: 120, completedAt: new Date(Date.now() - 2 * 3600e3).toISOString() }, game);
    await request('POST', `/api/quests/${quest._id}/scores`, null, { userId: players[1].id, points: 80, completedAt: new Date(Date.now() - 2 * 3600e3).toISOString() }, game);
    return { quest, players, tickets };
  }

  // 1. Test 13 exactly: "Fill from ranking", then the website's Publish button
  //    (QuestAfterEvent.tsx save(true): PUT the places, then POST publish).
  {
    const { quest, tickets } = await questWithScores('Glam', 'virtual');
    const drafted = await request('POST', `/api/admin/quests/${quest._id}/ranking/draft`, a, {});
    check(drafted.status === 200, 'Test 13: the draft is filled from the ranking', drafted.data);
    const shown = await request('GET', `/api/admin/quests/${quest._id}/results`, a);
    const winners = shown.data.winners.map((w) => ({ ticketId: w.ticketId, place: w.place, prizeNote: w.prizeNote, prizeCents: w.prizeCents }));
    const saved = await request('PUT', `/api/admin/quests/${quest._id}/results`, a, { winners });
    check(saved.status === 200 && saved.data.winners.map((w) => w.points).join(',') === '120,80', 'Test 13: saving the places on the website keeps the points (120 and 80)', saved.data);
    const pub = await request('POST', `/api/admin/quests/${quest._id}/results/publish`, a, {});
    check(pub.status === 200, 'Test 13: results published', pub.data);
    const claims = await PrizeClaim.find({ quest: quest._id }).sort({ place: 1 }).lean();
    check(claims.length === 2 && claims[0].points === 120 && claims[1].points === 80, 'Test 13: the prizes keep the winners\' points (120 and 80)', claims.map((c) => ({ place: c.place, points: c.points })));
    check(claims[0].amountCents === 600 && claims[1].amountCents === 400, 'Test 13: prizes are the 60/40 split of $10', claims.map((c) => c.amountCents));
    const locked = await request('PUT', `/api/admin/quests/${quest._id}/scores`, a, { scores: [{ ticketId: String(tickets[1]._id), points: 999 }], reason: 'Late change' });
    check(locked.status === 409, 'Test 13: after publishing, points are locked', locked.data);
    const again = await request('PUT', `/api/admin/quests/${quest._id}/results`, a, { winners });
    check(again.status === 409, 'Test 13: published results cannot be saved again', again.data);
  }

  // 2. Venue Sprint in the 1,000-member run: an in-person quest whose places were
  //    typed in by hand (no "Fill from ranking"), then published with the button.
  {
    const { quest, tickets } = await questWithScores('Venue', 'in_person');
    const saved = await request('PUT', `/api/admin/quests/${quest._id}/results`, a, { winners: [{ ticketId: String(tickets[0]._id), place: 1, prizeNote: '', prizeCents: 600 }, { ticketId: String(tickets[1]._id), place: 2, prizeNote: '', prizeCents: 400 }] });
    check(saved.status === 200, 'Venue Sprint: places saved by hand', saved.data);
    const pub = await request('POST', `/api/admin/quests/${quest._id}/results/publish`, a, {});
    check(pub.status === 200, 'Venue Sprint: results published', pub.data);
    const claims = await PrizeClaim.find({ quest: quest._id }).sort({ place: 1 }).lean();
    check(claims.length === 2 && claims[0].points === 120 && claims[1].points === 80, 'Venue Sprint: 2/2 prize claims keep the points', claims.map((c) => ({ place: c.place, points: c.points })));
    const result = await QuestResult.findOne({ quest: quest._id }).lean();
    check(result.winners.every((w) => w.points !== null), 'Venue Sprint: the published results hold each winner\'s points', result.winners);
  }

  // 3. A winner with no points reported (an in-person quest scored on paper):
  //    publishing still works; the prize simply has no points.
  {
    const { quest, tickets, players } = await questWithScores('Paper', 'in_person');
    const third = await User.create({ profile: { username: `LkPaperZed${suffix}`, usernameNormalized: `lkpaperzed${suffix}`, firstName: 'Zed', avatarKey: 'green-knight' }, email: `lkpaperzed_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants' });
    const t3 = await Ticket.create({ code: `LK-Paper-${suffix}-Zed`, order: new mongoose.Types.ObjectId(), user: third._id, quest: quest._id, ticketType: new mongoose.Types.ObjectId(), status: 'checked_in' });
    const saved = await request('PUT', `/api/admin/quests/${quest._id}/results`, a, { winners: [{ ticketId: String(t3._id), place: 1, prizeCents: 600 }, { ticketId: String(tickets[0]._id), place: 2, prizeCents: 400 }] });
    check(saved.status === 200, 'no points reported: places can still be saved', saved.data);
    const pub = await request('POST', `/api/admin/quests/${quest._id}/results/publish`, a, {});
    check(pub.status === 200, 'no points reported: results still publish', pub.data);
    const claims = await PrizeClaim.find({ quest: quest._id }).sort({ place: 1 }).lean();
    check(claims.length === 2 && claims[0].points === null && claims[1].points === 120, 'no points reported: that prize has no points, the other keeps its 120', claims.map((c) => ({ place: c.place, points: c.points })));
    void players;
  }

  if (env.key === undefined) delete process.env.GAME_REWARDS_KEY; else process.env.GAME_REWARDS_KEY = env.key;
  console.log(`\nresults lock points: ${ok} passed, ${bad} failed`);
  return { pass: ok, fail: bad };
}

module.exports = { run };
