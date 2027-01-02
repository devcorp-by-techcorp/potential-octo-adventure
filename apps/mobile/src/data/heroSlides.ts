/**
 * The public front page's slide feature: slide one is the studio line, the rest each carry one kind
 * of session. Copy is HERO_SLIDES in _ds/StudioSuite-Mobile.dc.html. The family, maternity, newborn
 * and pets photographs differ from the prototype's, whose samples do not show those subjects; they
 * are the ones the website uses (web/src/data/hero-slides.js). All are illustrative samples.
 */
import { MARKETING } from "./seed";

export interface HeroSlide { kicker: string; pid: string; headline: string; lede: string }

export const HERO_SLIDES: HeroSlide[] = [
  { kicker: "The studio", pid: "1511285560929-80b456fea0bc", headline: MARKETING.headline, lede: MARKETING.lede },
  {
    kicker: "Weddings", pid: "1519741497674-611481863552",
    headline: "Weddings, photographed as the day unfolds.",
    lede: "Full-day coverage from preparations to the last dance, with a second photographer where the run sheet calls for one.",
  },
  {
    kicker: "Events", pid: "1511795409834-ef04bbd61622",
    headline: "Events, covered to the run sheet.",
    lede: "Launches, milestones and corporate evenings — speeches, room detail and candid frames, delivered on a short turnaround.",
  },
  {
    kicker: "Family portraits", pid: "1511895426328-dc8714191300",
    headline: "Family portraits that look like your family.",
    lede: "An hour on location or in studio, led by the children rather than a shot list, with prints sized for the wall you have in mind.",
  },
  {
    kicker: "Maternity", pid: "1558636411-95b6f3dbfa6a",
    headline: "Maternity, unhurried and close to home.",
    lede: "Late-pregnancy sessions in soft window light or at golden hour, timed for the weeks you feel most yourself.",
  },
  {
    kicker: "Newborn", pid: "1535571393765-ea44927160be",
    headline: "Newborn sessions on their schedule.",
    lede: "A gentle studio morning within the first fortnight, paced around feeds and sleep, with siblings and grandparents welcome.",
  },
  {
    kicker: "Pets", pid: "1552053831-71594a27632d",
    headline: "Pets, patiently waited out.",
    lede: "Park or studio sessions built around your animal — long lens, quiet handling, and as much time as it takes to get the look.",
  },
];
