"use strict";

/**
 * One-shot: for each game with Auto task queue on, fetch ~3 recent version
 * content guides, parse event labels tied to that version, and seed
 * extraScan.sightings so recurring names light up in Games → Data / Scan review.
 */
const fs = require("fs");
const https = require("https");
const diskSave = require("./disk-save");
const { parseGame8Html, discoverFollowUps, normLabel } = require("./extra-scan-parse");

function cmpVersion(a, b) {
  const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function cleanText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function fetchText(url, redirectsLeft) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { "User-Agent": "GachaTracker extra-scan", Accept: "text/html" } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          const next = new URL(res.headers.location, url).href;
          res.resume();
          fetchText(next, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error("HTTP " + res.statusCode + " for " + url));
          return;
        }
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      }
    );
    req.setTimeout(25000, () => {
      req.destroy(new Error("Timed out: " + url));
    });
    req.on("error", reject);
  });
}

function guideScore(text) {
  const t = String(text || "");
  if (
    /redeem code|maintenance|countdown|pre-install|how to|free 5-star|players'? report|player'?s report|events?( and|&) schedule|all events|list of events/i.test(
      t
    )
  ) {
    return -10;
  }
  let score = 0;
  if (/release date and content guide/i.test(t)) score += 8;
  if (/release date, banners, and summary/i.test(t)) score += 7;
  if (/update summary|update release date/i.test(t)) score += 6;
  if (/content guide/i.test(t)) score += 4;
  if (/^version\s+\d+\.\d+$/i.test(t)) score += 3;
  if (/banners$/i.test(t)) score += 1;
  if (/livestream/i.test(t)) score -= 2;
  if (/codes$/i.test(t)) score -= 4;
  return score;
}

/** "4.7 Planar Fissure" and "Planar Fissure" are the same recurring mode. */
function stripVersionPrefix(label) {
  return String(label || "")
    .replace(/^◆\s*/, "")
    .replace(/^\d+\.\d+\s+/, "")
    .trim();
}

function pageTitle(html) {
  const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return cleanText(m && m[1] ? m[1] : "");
}

function isScheduleDump(html, parsed, pageVer) {
  const title = pageTitle(html);
  if (/events?( and|&)? schedule|all events and schedule|list of (all )?events/i.test(title)) return true;
  const versions = new Set();
  (parsed.events || []).forEach((ev) => {
    if (ev && ev.version) versions.add(ev.version);
  });
  if (versions.size <= 2) return false;
  const foreign = [...versions].filter((v) => v && pageVer && cmpVersion(v, pageVer) < 0);
  return foreign.length >= 2;
}

function discoverVersionGuides(html, pageUrl) {
  const gamePath = new URL(pageUrl).pathname.replace(/\/$/, "");
  const links = [];
  const re = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const text = cleanText(m[4]);
    if (!text || text.length > 110) continue;
    let href = m[1] || m[2] || m[3];
    try {
      href = new URL(href, pageUrl).href;
    } catch (_) {
      continue;
    }
    if (!href.includes("game8.co") || !href.includes(gamePath + "/archives/")) continue;
    const verMatch = text.match(/\b(\d+\.\d+)\b/);
    if (!verMatch) continue;
    const score = guideScore(text);
    if (score < 1) continue;
    links.push({ href, text, ver: verMatch[1], score });
  }
  const byHref = new Map();
  links.forEach((link) => {
    const prev = byHref.get(link.href);
    if (!prev || link.score > prev.score) byHref.set(link.href, link);
  });
  return Array.from(byHref.values()).sort(
    (a, b) => b.score - a.score || cmpVersion(b.ver, a.ver)
  );
}

function extraScanNorm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Labels that belong to this guide's version — avoids ongoing leftovers on old pages. */
function eventLabelsForVersion(html, intendedVer) {
  const parsed = parseGame8Html(html);
  const pageVer = parsed.version || intendedVer || "";
  const target = intendedVer && pageVer && cmpVersion(intendedVer, pageVer) === 0
    ? intendedVer
    : pageVer || intendedVer || "";
  // If the guide claims a much newer version than the body parses, treat as stub/leak page.
  if (intendedVer && pageVer && cmpVersion(intendedVer, pageVer) > 0) {
    return { version: pageVer, labels: [], stub: true, parsedVersion: pageVer };
  }
  if (isScheduleDump(html, parsed, pageVer || target)) {
    return { version: target || pageVer, labels: [], stub: true, parsedVersion: pageVer, schedule: true };
  }
  const labels = [];
  const seen = new Set();
  (parsed.events || []).forEach((ev) => {
    if (!ev || !ev.title) return;
    const ver = ev.version || pageVer;
    if (target && ver && ver !== target) return;
    const display = stripVersionPrefix(ev.title);
    const key = normLabel(display);
    if (!key || seen.has(key)) return;
    seen.add(key);
    labels.push(display);
  });
  return { version: target || pageVer, labels, stub: false, parsedVersion: pageVer };
}

function seedSightings(labelsByVersion) {
  const sightings = {};
  const now = new Date().toISOString();
  labelsByVersion.forEach(({ version, labels }) => {
    const ver = String(version || "").trim();
    (labels || []).forEach((label) => {
      const key = extraScanNorm(label);
      if (!key) return;
      const prev = sightings[key] || { label, count: 0, versions: [] };
      const versions = Array.isArray(prev.versions) ? prev.versions.slice() : [];
      if (ver && versions.indexOf(ver) === -1) versions.push(ver);
      sightings[key] = {
        label: String(label || prev.label || key).trim(),
        count: Math.max(versions.length, 1),
        lastSeenAt: now,
        lastVersion: ver || prev.lastVersion || "",
        versions: versions.slice(-12),
      };
    });
  });
  return sightings;
}

async function collectGuideCandidates(hub) {
  const hubHtml = await fetchText(hub, 4);
  const found = discoverVersionGuides(hubHtml, hub);
  const follows = discoverFollowUps(hubHtml, hub);
  for (const url of follows) {
    if (found.some((g) => g.href === url)) continue;
    try {
      const html = await fetchText(url, 4);
      discoverVersionGuides(html, hub).forEach((g) => {
        if (!found.some((have) => have.href === g.href)) found.push(g);
      });
      // The follow-up page itself may be a good guide (skip schedule dumps).
      const parsed = parseGame8Html(html);
      if (
        parsed.version &&
        (parsed.events || []).length &&
        !isScheduleDump(html, parsed, parsed.version)
      ) {
        found.push({
          href: url,
          text: "follow-up " + parsed.version,
          ver: parsed.version,
          score: 5,
        });
      }
    } catch (_) {
      /* skip */
    }
  }
  found.sort((a, b) => b.score - a.score || cmpVersion(b.ver, a.ver));
  return found;
}

async function pickThreeVersionPages(hub) {
  const candidates = await collectGuideCandidates(hub);
  const chosen = [];
  const usedVer = new Set();
  const usedHref = new Set();

  for (const guide of candidates) {
    if (chosen.length >= 3) break;
    if (usedHref.has(guide.href)) continue;
    try {
      const html = await fetchText(guide.href, 4);
      const parsed = eventLabelsForVersion(html, guide.ver);
      if (parsed.stub || !parsed.version || !parsed.labels.length) continue;
      if (usedVer.has(parsed.version)) continue;
      usedVer.add(parsed.version);
      usedHref.add(guide.href);
      chosen.push({
        href: guide.href,
        version: parsed.version,
        labels: parsed.labels,
        linkText: guide.text,
      });
    } catch (_) {
      /* skip */
    }
  }

  // Prefer newest three if we somehow got more candidates out of order.
  chosen.sort((a, b) => cmpVersion(b.version, a.version));
  return chosen.slice(0, 3);
}

async function seedGame(game) {
  const hub = (game.extraScan && game.extraScan.urls && game.extraScan.urls[0]) || null;
  if (!hub) throw new Error("No hub URL");
  const pages = await pickThreeVersionPages(hub);
  if (!game.extraScan || typeof game.extraScan !== "object") game.extraScan = {};
  game.extraScan.sightings = seedSightings(pages);
  game.extraScan.recurringSeededAt = new Date().toISOString();
  game.extraScan.recurringSeedVersions = pages.map((p) => p.version);

  const recurring = Object.keys(game.extraScan.sightings)
    .map((key) => game.extraScan.sightings[key])
    .filter((hit) => hit && ((Number(hit.count) || 0) >= 2 || (hit.versions || []).length >= 2))
    .sort(
      (a, b) =>
        (Number(b.count) || 0) - (Number(a.count) || 0) ||
        String(a.label).localeCompare(String(b.label))
    );

  return {
    guides: pages.map((p) => ({
      version: p.version,
      href: p.href,
      events: p.labels.length,
      labels: p.labels,
    })),
    recurring: recurring.map((hit) => ({
      label: hit.label,
      count: hit.count,
      versions: hit.versions || [],
    })),
  };
}

async function main() {
  const savePath = diskSave.saveFile();
  const backupFresh = savePath + ".bak-recurring-seed";
  // Prefer the pre-seed backup so a re-run does not stack on the first pass.
  const sourcePath = fs.existsSync(backupFresh) ? backupFresh : savePath;
  const save = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  const games = Array.isArray(save.games) ? save.games : [];
  const enabled = games.filter((g) => g && g.extraScan && g.extraScan.enabled);
  if (!enabled.length) {
    console.log("No games have Auto task queue enabled.");
    return;
  }

  if (sourcePath === savePath) {
    fs.copyFileSync(savePath, backupFresh);
    console.log("Backup:", backupFresh);
  } else {
    console.log("Restoring from:", backupFresh);
  }
  console.log("Seeding recurring sightings for", enabled.length, "game(s)…\n");

  const summary = [];
  for (const game of enabled) {
    process.stdout.write("→ " + (game.name || game.id) + " … ");
    try {
      const report = await seedGame(game);
      console.log(
        "versions " +
          (report.guides.map((g) => g.version).join(", ") || "(none)") +
          " · recurring " +
          report.recurring.length
      );
      summary.push({ name: game.name, report });
    } catch (err) {
      console.log("FAILED:", err.message || err);
      summary.push({ name: game.name, error: err.message || String(err) });
    }
  }

  diskSave.writeSave(JSON.stringify(save));
  console.log("\nSaved:", savePath);
  console.log("\n=== Recurring candidates ===");
  summary.forEach((entry) => {
    console.log("\n" + entry.name);
    if (entry.error) {
      console.log("  error:", entry.error);
      return;
    }
    entry.report.guides.forEach((g) => {
      console.log("  " + g.version + "  " + g.events + " events  " + g.href);
    });
    if (!entry.report.recurring.length) {
      console.log("  (no overlapping event names across the scanned versions)");
      return;
    }
    entry.report.recurring.forEach((hit) => {
      console.log("  • " + hit.label + "  [" + (hit.versions || []).join(", ") + "]");
    });
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
