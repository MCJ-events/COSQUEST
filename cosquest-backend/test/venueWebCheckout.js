// A paid ticket for a LIVE "be at the venue" quest, bought on the website
// (simulation report, 28 Nov 2026: 10/10 website tries refused because the
// checkout page never sent the position). The server half: the website's
// checkout call takes the position like the app's, refuses without it or from
// far away, and sells within the radius. The page half is
// app/services/venuePosition.ts + app/app/checkout/index.tsx.
const User = require('../src/models/User');
const Quest = require('../src/models/Quest');
const { signToken } = require('../src/utils/token');

async function run(baseUrl) {
  let ok = 0;
  let bad = 0;
  const check = (cond, name, value) => {
    if (cond) { ok += 1; console.log(`  ok  - ${name}`); }
    else { bad += 1; console.log(`FAIL - ${name}`, JSON.stringify(value)?.slice(0, 1200)); }
  };
  async function request(method, path, token, body) {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  }
  const suffix = `${Date.now() % 1e7}${Math.floor(Math.random() * 100)}`;
  const hour = 3600e3;
  const user = await User.create({ profile: { username: `VwBuyer${suffix}`, usernameNormalized: `vwbuyer${suffix}`, firstName: 'Vee', lastName: 'Test', avatarKey: 'green-knight', age: 30 }, email: `vwbuyer_${suffix}@example.com`, onboardingComplete: true, faction: 'ascendants' });
  const token = signToken(user.id, user.tokenVersion);
  const venue = { name: 'Waterfront Plaza', address: '1 Harbor Dr', city: 'San Diego', country: 'United States', lat: 32.7157, lng: -117.1611 };
  const quest = await Quest.create({ slug: `venue-web-${suffix}`, title: 'Venue Sprint (web)', status: 'upcoming', isPublished: true, startsAt: new Date(Date.now() - hour), endsAt: new Date(Date.now() + 2 * hour), location: venue, prizePool: { amount: 0, currency: 'USD' }, entryFee: { amount: 10, currency: 'USD' }, maxParticipants: 10, requireAtVenue: true, venueRadiusMeters: 200 });
  const pass = async () => {
    const link = await request('POST', '/api/payments/handoff', token, { questId: quest.id });
    const h = new URL(link.data.url).searchParams.get('h');
    const redeemed = await request('POST', '/api/payments/handoff/redeem', null, { h });
    return redeemed;
  };

  const redeemed = await pass();
  check(redeemed.status === 200 && redeemed.data.quest.requireAtVenue === true && redeemed.data.quest.startsAt && redeemed.data.quest.endsAt, 'the website page learns the quest needs the buyer at the venue (requireAtVenue + dates)', redeemed.data?.quest);
  const cp = redeemed.data.checkoutToken;
  // Official rules, when published, are accepted on the page (as the buyer does).
  const rules = await request('GET', '/api/rules', null);
  const version = rules.status === 200 ? (rules.data?.version ?? rules.data?.rules?.version) : undefined;
  const accepted = version ? { acceptedRulesVersion: version } : {};
  const without = await request('POST', '/api/payments/checkout', cp, { ...accepted });
  check(without.status === 403 && without.data.code === 'location_required', 'website checkout without a position: refused (what the page did before the fix)', without.data);
  const far = await request('POST', '/api/payments/checkout', cp, { ...accepted, position: { lat: 32.75, lng: -117.16, accuracy: 20 } });
  check(far.status === 403 && far.data.code === 'not_at_venue', 'website checkout from 3+ km away: refused', far.data);
  const near = await request('POST', '/api/payments/checkout', cp, { ...accepted, position: { lat: 32.7166, lng: -117.1611, accuracy: 15 } });
  check(near.status === 201 && near.data.checkoutUrl && near.data.order?.id, 'website checkout at the venue with the position: Stripe\'s page opens', near.data);

  console.log(`\nvenue website checkout: ${ok} passed, ${bad} failed`);
  return { pass: ok, fail: bad };
}

module.exports = { run };
