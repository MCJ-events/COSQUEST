import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { needsVenuePosition, venueLocationHelp } from "../venuePosition.ts";

const hour = 3600e3;
const now = Date.parse("2026-11-29T18:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

describe("venue position on the website checkout", () => {
  it("is needed while a be-at-the-venue quest is live", () => {
    assert.equal(needsVenuePosition({ requireAtVenue: true, startsAt: iso(now - hour), endsAt: iso(now + hour) }, now), true);
  });
  it("is needed a few minutes before the start (clock slack)", () => {
    assert.equal(needsVenuePosition({ requireAtVenue: true, startsAt: iso(now + 2 * 60e3), endsAt: iso(now + hour) }, now), true);
  });
  it("is not needed for tickets bought well ahead", () => {
    assert.equal(needsVenuePosition({ requireAtVenue: true, startsAt: iso(now + 24 * hour), endsAt: iso(now + 26 * hour) }, now), false);
  });
  it("is not needed when the quest has no venue rule", () => {
    assert.equal(needsVenuePosition({ requireAtVenue: false, startsAt: iso(now - hour), endsAt: iso(now + hour) }, now), false);
    assert.equal(needsVenuePosition(null, now), false);
  });
  it("is not needed without dates", () => {
    assert.equal(needsVenuePosition({ requireAtVenue: true }, now), false);
  });
  it("names the venue in the help text", () => {
    assert.match(venueLocationHelp("Waterfront Plaza"), /Waterfront Plaza/);
    assert.match(venueLocationHelp(null), /the venue/);
  });
});
