// Live "be at the venue" quests: the server only sells a ticket while the
// quest is live when the buyer's position is within the venue radius
// (cosquest-backend src/utils/tickets.js checkAtVenue). The website's checkout
// page must therefore send the position, or every try is refused
// (simulation report, 28 Nov 2026: 10/10 website tries refused).

type VenueQuest = { requireAtVenue?: boolean | null; startsAt?: string | null; endsAt?: string | null } | null | undefined;

// A few minutes of slack either side, so a phone clock that is slightly off
// still sends the position the server will ask for.
const SLACK_MS = 5 * 60 * 1000;

/** True when paying for this quest now needs the buyer's position. */
export function needsVenuePosition(quest: VenueQuest, now: number = Date.now()): boolean {
  if (!quest?.requireAtVenue) return false;
  const starts = quest.startsAt ? new Date(quest.startsAt).getTime() : NaN;
  const ends = quest.endsAt ? new Date(quest.endsAt).getTime() : NaN;
  if (!Number.isFinite(starts) || !Number.isFinite(ends)) return false;
  return now >= starts - SLACK_MS && now < ends + SLACK_MS;
}

/** The message to show when the position could not be read. */
export function venueLocationHelp(venueName?: string | null): string {
  return `Be at ${venueName || "the venue"} to join: allow location for this site in your browser, then tap Pay again.`;
}
