"use strict";

const assert = require("../lib/assert");
const scan = require("../../scripts/extra-scan-parse");

function check(name, fn) {
  try {
    fn();
    return { name, ok: true };
  } catch (err) {
    return {
      name,
      ok: false,
      error: err && err.message ? err.message : String(err),
      actual: err && err.actual,
      expected: err && err.expected,
    };
  }
}

const DETAIL = [
  "<h2>Spooky Funhouse Tales Event Information</h2>",
  "<table><tr><th>Event Start</th><td><span>October 22, 2026</span></td></tr>",
  "<tr><th>Event End</th><td><span>November 30, 2026</span></td></tr></table>",
].join("");

const SCHEDULE = [
  "<h2>Zenless Zone Zero Ongoing Event Schedule</h2>",
  "<table><tr><th>Event</th><th>Duration</th></tr>",
  "<tr><td><a href='/games/Zenless-Zone-Zero/archives/618093'>Angels Support Operation</a></td>",
  "<th>Start</th><td>September 9, 2026</td></tr>",
  "<tr><th>End</th><td>November 30, 2026</td></tr></table>",
  "<h2>List of All Upcoming Events</h2>",
  "<table><tr><td><a href='https://game8.co/games/Zenless-Zone-Zero/archives/630803'>Spooky Funhouse Tales</a></td>",
  "<th>Start</th><td>October 22, 2026</td></tr>",
  "<tr><th>End</th><td>November 30, 2026</td></tr>",
  "<tr><td><a href='/games/Zenless-Zone-Zero/archives/631039'>Cyber Miracle Healer, On Duty!</a></td>",
  "<th>Start</th><td>October 28, 2026</td></tr>",
  "<tr><th>End</th><td>November 16, 2026</td></tr></table>",
  "<h2>Zenless Zone Zero Permanent Events</h2>",
  "<a href='/games/Zenless-Zone-Zero/archives/1'>Road to Proxy Greatness</a>",
  "<h2>Zenless Zone Zero Past Events</h2>",
  "<a href='/games/Zenless-Zone-Zero/archives/2'>Old Festival</a>",
].join("");

module.exports = {
  name: "extra-scan-event-dates",
  title: "Extra scan reads each event page for start and end",
  run() {
    const checks = [];

    checks.push(check("Event page: Event Start and Event End become dates", () => {
      const dates = scan.parseEventDetail(DETAIL);
      assert.equal(dates.startDate, "2026-10-22");
      assert.equal(dates.endDate, "2026-11-30");
      assert.equal(dates.endDateTBD, false);
    }));

    checks.push(check("Event page: start row still counts when an earlier heading is open", () => {
      const html = "<th><div>Guide contents</div><th>Event Start</th><td>September 10, 2026</td></th><tr><th>Event End</th><td>October 19, 2026</td></tr>";
      const dates = scan.parseEventDetail(html);
      assert.equal(dates.startDate, "2026-09-10");
      assert.equal(dates.endDate, "2026-10-19");
    }));

    checks.push(check("Event page: permanent end stays open", () => {
      const dates = scan.parseEventDetail("<tr><th>Event Start</th><td>October 22, 2026</td></tr><tr><th>Event End</th><td>Permanent</td></tr>");
      assert.equal(dates.startDate, "2026-10-22");
      assert.equal(dates.endDate, null);
      assert.equal(dates.sawEnd, true);
    }));

    checks.push(check("Schedule table: End cell stays on that event", () => {
      const parsed = scan.parseGame8Html(SCHEDULE);
      const spooky = parsed.events.find((ev) => ev.title === "Spooky Funhouse Tales");
      const cyber = parsed.events.find((ev) => ev.title === "Cyber Miracle Healer, On Duty!");
      assert.ok(spooky, "spooky listed");
      assert.equal(spooky.startDate, "2026-10-22");
      assert.equal(spooky.endDate, "2026-11-30");
      assert.equal(cyber.startDate, "2026-10-28");
      assert.equal(cyber.endDate, "2026-11-16");
    }));

    checks.push(check("Discovery: ongoing and upcoming event links, not past or permanent", () => {
      const links = scan.discoverEventPages(SCHEDULE, "https://game8.co/games/Zenless-Zone-Zero/archives/457176");
      const titles = links.map((link) => link.title);
      assert.ok(titles.indexOf("Angels Support Operation") >= 0, "ongoing");
      assert.ok(titles.indexOf("Spooky Funhouse Tales") >= 0, "upcoming");
      assert.ok(titles.indexOf("Road to Proxy Greatness") < 0, "permanent skipped");
      assert.ok(titles.indexOf("Old Festival") < 0, "past skipped");
      const spooky = links.find((link) => link.title === "Spooky Funhouse Tales");
      assert.equal(spooky.href, "https://game8.co/games/Zenless-Zone-Zero/archives/630803");
    }));

    checks.push(check("Merge: event page dates override the listing and add a missing event", () => {
      const listing = [
        "<h2>Version 3.2 New Events</h2>",
        "<table><tr><td>Angels Support Operation</td><td>Complete event objectives.</td></tr></table>",
      ].join("");
      const merged = scan.mergeGame8Pages([listing], [
        { title: "Angels Support Operation", html: "<tr><th>Event Start</th><td>September 9, 2026</td></tr><tr><th>Event End</th><td>November 30, 2026</td></tr>" },
        { title: "Spooky Funhouse Tales", html: DETAIL },
      ]);
      const angels = merged.tasks.find((task) => task.label === "Angels Support Operation");
      const spooky = merged.tasks.find((task) => task.label === "Spooky Funhouse Tales");
      assert.ok(angels, "angels kept");
      assert.equal(angels.startDate, "2026-09-09");
      assert.equal(angels.endDate, "2026-11-30");
      assert.equal(angels.endDateTBD, false);
      assert.ok(spooky, "spooky added from its page");
      assert.equal(spooky.startDate, "2026-10-22");
      assert.equal(spooky.endDate, "2026-11-30");
      assert.equal(merged.updateEndDate, "2026-11-30");
    }));

    checks.push(check("Schedule date wins when it is a later cycle than the event page", () => {
      const schedule = [
        "<h2>Upcoming Events</h2><table>",
        "<tr><td>Advanced Bounty - Area Patrol</td><th>Start</th><td>November 4, 2026</td></tr>",
        "<tr><th>End</th><td>November 9, 2026</td></tr></table>",
      ].join("");
      const merged = scan.mergeGame8Pages([schedule], [
        { title: "Advanced Bounty: Area Patrol", startDate: "2026-09-23", endDate: "2026-09-28", sawEnd: true },
      ]);
      const task = merged.tasks.find((item) => /advanced bounty/i.test(item.label));
      assert.equal(task.startDate, "2026-11-04");
      assert.equal(task.endDate, "2026-11-09");
    }));

    checks.push(check("Hub follow-up includes an unquoted events schedule link", () => {
      const hub = "<a href=/games/Zenless-Zone-Zero/archives/457176>All Events and Schedule</a>";
      const links = scan.discoverFollowUps(hub, "https://game8.co/games/Zenless-Zone-Zero");
      assert.ok(links.indexOf("https://game8.co/games/Zenless-Zone-Zero/archives/457176") >= 0);
    }));

    checks.push(check("Upcoming Version X.Y speculation does not drop current-version stories", () => {
      const html = [
        "<div class='p-archiveContent__main'>",
        "<h2>Everything New in Honkai: Star Rail</h2>",
        "<h3>Version 4.7 Released</h3>",
        "<p>Version 4.6 was released on November 10, 2026 (UTC-5).</p>",
        "<p>Ellen will likely be released in Phase 1 of Version 4.8! She is one of the characters who will be released with the collaboration.</p>",
        "<th>Version 4.7 New Mission</th>",
        "<table><tr><td>Now, Lay Laughter to All Stars</td></tr></table>",
        "<th>Version 4.7 New Events</th>",
        "<table><tr><td>The Fluffy Movie: Overheated</td><td>November 11, 2026 - December 23, 2026</td></tr></table>",
        "</div>",
      ].join("");
      const parsed = scan.parseGame8Html(html);
      assert.equal(parsed.version, "4.7", "current released version");
      assert.ok(parsed.stories.some((s) => /Lay Laughter/i.test(s.title)), "story row kept");
      const merged = scan.mergeGame8Pages([html], []);
      assert.equal(merged.version, "4.7", "undated Released heading beats older dated release");
      assert.equal(merged.nextVersion, "4.8");
      const story = merged.tasks.find((t) => t.kind === "STORY" && /Lay Laughter/i.test(t.label));
      assert.ok(story, "story task proposed");
      assert.equal(story.checked, true, "current-version story stays checked");
    }));

    checks.push(check("ZZZ hub: ZZZ 3.3 Quests/Events tables without Version word", () => {
      const html = [
        "<div class='p-archiveContent__main'>",
        "<p>Zenless Zone Zero 3.3 went live on October 21, 2026 and featured Phoenix.</p>",
        "<th colspan=2>ZZZ 3.3 Quests</th>",
        "<td>Season 3 Chapter 4 - Journey to the Sky</td>",
        "<th colspan=2>ZZZ 3.3 Outfits</th>",
        "<td>The Illness Called Life</td>",
        "<th colspan=2>ZZZ 3.3 Events</th>",
        "<td>Spooky Funhouse Tales</td>",
        "<td>Advanced Bounty: Area Patrol</td>",
        "</div>",
      ].join("");
      const parsed = scan.parseGame8Html(html);
      assert.equal(parsed.version, "3.3");
      assert.ok(parsed.stories.some((s) => /Journey to the Sky/i.test(s.title)), "3.3 quest story");
      assert.ok(!parsed.stories.some((s) => /Illness Called Life/i.test(s.title)), "outfits not stories");
      assert.ok(parsed.events.some((e) => /Spooky Funhouse/i.test(e.title)), "3.3 event");
      const merged = scan.mergeGame8Pages([html], []);
      assert.ok(merged.tasks.some((t) => t.kind === "STORY" && /Journey to the Sky/i.test(t.label)));
      assert.ok(merged.tasks.some((t) => t.kind === "EVENT" && /Advanced Bounty/i.test(t.label)));
    }));

    checks.push(check("ZZZ 3.4 live guide wins over older 3.3 tables and keeps undated events", () => {
      const hub = [
        "<div class='p-archiveContent__main'>",
        "<p>ZZZ 3.4 released on December 2, 2026! It features the Sunbringers.</p>",
        "<p><a href='/games/Zenless-Zone-Zero/archives/633149'>3.4 Release Date and Content Guide</a></p>",
        "<p><a href='/games/Zenless-Zone-Zero/archives/641208'>3.5 Release Date and Content Guide</a></p>",
        "<th>ZZZ 3.3 Quests</th><td>Season 3 Chapter 4 - Journey to the Sky</td>",
        "<th>ZZZ 3.3 Events</th><td>Spooky Funhouse Tales</td>",
        "</div>",
      ].join("");
      const guide = [
        "<div class='p-archiveContent__main'>",
        "<p>Version 3.4 is now live!</p>",
        "<p>ZZZ 3.4 released on December 2, 2026.</p>",
        "<th>ZZZ 3.4 Quests</th>",
        "<td>Season 3 Chapter 5 - The Finality of the Day</td>",
        "<th>ZZZ 3.4 Events</th>",
        "<td>Lost in a Theatrical Dream</td>",
        "<td>Speak Your Mind Tea Party!</td>",
        "<td>Opening Act: Enter the Knight</td>",
        "<td>Help out during the music event with Pom-Pom and clear stages for a successful Bangboo party!</td>",
        "</div>",
      ].join("");
      assert.equal(scan.parseGame8Html(guide).version, "3.4", "live 3.4 not future 3.5");
      const follows = scan.discoverFollowUps(hub, "https://game8.co/games/Zenless-Zone-Zero");
      assert.ok(follows.some((u) => /633149/.test(u)), "follow 3.4 content guide");
      assert.ok(follows.some((u) => /641208/.test(u)), "also follow next 3.5 guide when linked");
      assert.ok(follows.indexOf(follows.find((u) => /633149/.test(u))) <= follows.indexOf(follows.find((u) => /641208/.test(u))), "released guide before next");
      const merged = scan.mergeGame8Pages([hub, guide], []);
      assert.equal(merged.version, "3.4");
      assert.equal(merged.nextVersion, "3.5");
      assert.ok(merged.tasks.some((t) => t.kind === "STORY" && /Finality of the Day/i.test(t.label)), "3.4 story");
      assert.ok(merged.tasks.some((t) => /Theatrical Dream/i.test(t.label)), "3.4 event kept");
      assert.ok(merged.tasks.some((t) => /Opening Act/i.test(t.label)), "opening act event");
      assert.ok(!merged.tasks.some((t) => /Help out during the music/i.test(t.label)), "description cell skipped");
    }));

    checks.push(check("ZZZ event table: keep titles, drop description blurbs", () => {
      const html = [
        "<div class='p-archiveContent__main'>",
        "<p>Version 3.4 is now live!</p>",
        "<th colspan=2>ZZZ 3.4 Events</th>",
        "<td>Opening Act: Enter the Knight</td>",
        "<td>Surprises Are on the Way</td>",
        "<td>Make a two-person teams to complete the relay battles!</td>",
        "<td>Proxies can join the Check-In Event to earn Polychrome rewards!</td>",
        "<td>Speak Your Mind Tea Party!</td>",
        "</div>",
      ].join("");
      const parsed = scan.parseGame8Html(html);
      const titles = parsed.events.map((e) => e.title);
      assert.ok(titles.indexOf("Opening Act: Enter the Knight") >= 0, "title kept");
      assert.ok(titles.indexOf("Speak Your Mind Tea Party!") >= 0, "title with bang kept");
      assert.ok(titles.indexOf("Make a two-person teams to complete the relay battles!") < 0, "relay blurb dropped");
      assert.ok(titles.indexOf("Proxies can join the Check-In Event to earn Polychrome rewards!") < 0, "check-in blurb dropped");
    }));

    checks.push(check("Blurb filter is game-agnostic (HSR / WuWa style copy)", () => {
      assert.equal(scan.looksLikeEventBlurb("Trailblazers can join the event to earn Stellar Jade rewards!"), true);
      assert.equal(scan.looksLikeEventBlurb("Rovers can complete stages during the limited event window."), true);
      assert.equal(scan.looksLikeEventBlurb("Help out during the music event with Pom-Pom and clear stages for a successful Bangboo party!"), true);
      assert.equal(scan.looksLikeEventBlurb("Complete the daily objectives to claim rewards"), true);
      assert.equal(scan.looksLikeEventBlurb("Garden of Plenty"), false);
      assert.equal(scan.looksLikeEventBlurb("Planar Fissure"), false);
      assert.equal(scan.looksLikeEventBlurb("Gift of Odyssey"), false);
      assert.equal(scan.headingIsTask("Garden of Plenty", "event"), true, "real titles stay tasks; hide list is per-user");
      assert.equal(scan.headingIsTask("Trailblazers can join the event to earn Stellar Jade rewards!", "event"), false);
    }));

    checks.push(check("Latest+next version: next-patch story is proposed unchecked", () => {
      const pages = [
        [
          "<div class='p-archiveContent__main'>",
          "<p>Version 3.4 is now live!</p>",
          "<p>ZZZ 3.4 released on December 2, 2026.</p>",
          "<th>ZZZ 3.4 Quests</th><td>Season 3 Chapter 5 - The Finality of the Day</td>",
          "<th>ZZZ 3.4 Events</th><td>Lost in a Theatrical Dream</td>",
          "</div>",
        ].join(""),
        [
          "<div class='p-archiveContent__main'>",
          "<h2>Version 3.5 Summary</h2>",
          "<th>ZZZ 3.5 Quests</th><td>Season 3 Chapter 6 - Future Arc</td>",
          "<th>ZZZ 3.5 Events</th><td>Future Festival</td>",
          "</div>",
        ].join(""),
      ];
      const merged = scan.mergeGame8Pages(pages, []);
      assert.equal(merged.version, "3.4");
      assert.equal(merged.nextVersion, "3.5");
      const cur = merged.tasks.find((t) => t.kind === "STORY" && /Finality/i.test(t.label));
      const nxt = merged.tasks.find((t) => t.kind === "STORY" && /Future Arc/i.test(t.label));
      assert.ok(cur, "current story");
      assert.equal(cur.checked, true);
      assert.ok(nxt, "next story included");
      assert.equal(nxt.checked, false, "next patch unchecked by default");
      const futureEvent = merged.tasks.find((t) => /Future Festival/i.test(t.label));
      assert.ok(futureEvent, "next event included");
      assert.equal(futureEvent.checked, false);
    }));

    checks.push(check("Major version hop: 3.6 live + 4.0 tables uses 4.0 as next, unchecked", () => {
      const pages = [
        [
          "<div class='p-archiveContent__main'>",
          "<p>Version 3.6 is now live!</p>",
          "<th>ZZZ 3.6 Events</th><td>Glowing Treasure</td><td>December 2, 2099 - December 12, 2099</td>",
          "</div>",
        ].join(""),
        [
          "<div class='p-archiveContent__main'>",
          "<th>ZZZ 4.0 Events</th><td>Midnight Parade</td><td>December 2, 2099 - December 31, 2099</td>",
          "</div>",
        ].join(""),
      ];
      const merged = scan.mergeGame8Pages(pages, []);
      assert.equal(merged.version, "3.6");
      assert.equal(merged.nextVersion, "4.0", "nearest higher version, not forced 3.7");
      const cur = merged.tasks.find((t) => /Glowing Treasure/i.test(t.label));
      const nxt = merged.tasks.find((t) => /Midnight Parade/i.test(t.label));
      assert.ok(cur, "current event kept");
      assert.equal(cur.checked, true);
      assert.ok(nxt, "major-next event included");
      assert.equal(nxt.checked, false, "major-next unchecked");
      assert.equal(merged.updateEndDate, "2099-12-12", "reminder end ignores unchecked next-patch");
    }));

    checks.push(check("WuWa hub: h4 Version Quests + Main Quests cell becomes a story task", () => {
      const html = [
        "<div class='p-archiveContent__main'>",
        "<h3>Version 3.8 is Out Now!</h3>",
        "<h4>Version 3.8 Quests</h4>",
        "<table><tr><th>Main Quests</th></tr>",
        "<tr><td><b>Ch. 4 Act 5</b><hr> <a href='/x'>A Bouquet for Tomorrow</a></td></tr></table>",
        "<h4>Version 3.8 Events and Game Modes</h4>",
        "<table><tr><th>3.8 Available Events</th></tr>",
        "<tr><td>Dreamfield Odyssey</td></tr></table>",
        "</div>",
      ].join("");
      const parsed = scan.parseGame8Html(html);
      assert.equal(parsed.version, "3.8");
      assert.ok(parsed.stories.some((s) => /Bouquet for Tomorrow/i.test(s.title)), "main quest row");
      const merged = scan.mergeGame8Pages([html], []);
      const story = merged.tasks.find((t) => t.kind === "STORY" && /Bouquet for Tomorrow/i.test(t.label));
      assert.ok(story, "story task proposed");
      assert.ok(!/^3\.8\s+Ch\./i.test(story.label), "chapter/act prefix stripped");
      assert.ok(/3\.8\s+A Bouquet for Tomorrow/i.test(story.label), "label is version + title");
    }));

    const failed = checks.filter((c) => !c.ok);
    return { ok: failed.length === 0, checks, title: "Extra scan reads each event page for start and end" };
  },
};
