"use strict";

const assert = require("../lib/assert");
const fs = require("fs");
const path = require("path");
const {
  buildFullExportPayload,
  buildSlimPayload,
  roundTripExportImport,
  applySlimOntoLibrary,
  resolveBannerSource,
  findEndgameTask,
  cloneTaskWithoutImages,
  isEmbeddedImageUrl,
  mergeLoadedUserImageLibrary,
  countUserImageLibraryBlobs,
  normalizeLoadedUserImageLibrary,
  isSavePayloadImageHollow,
  decideBootImageWrite,
} = require("../lib/banner-export-import");

const ROOT = path.join(__dirname, "..", "..");
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function makeFixtureState() {
  return {
    games: [
      {
        id: "g1",
        name: "Demo",
        endgame: [
          {
            id: "eg_data",
            label: "Data URL banner",
            bannerSourceImage: TINY_PNG,
            bannerOverlayText: "Data",
            bannerViews: {
              home: { aspect: 16 / 9, scale: 1, x: 0, y: 0 },
              games: { aspect: 3 / 1, scale: 1, x: 0, y: 0 },
              board: { aspect: 21 / 9, scale: 1, x: 0, y: 0 },
            },
          },
          {
            id: "eg_user",
            label: "Library banner",
            bannerSourceImage: "userimg:uimg_banner1",
            bannerOverlayText: "Lib",
            bannerViews: {
              home: { aspect: 16 / 9, scale: 1.1, x: 2, y: 1 },
              games: null,
              board: { aspect: 21 / 9, scale: 1, x: 0, y: 0 },
            },
          },
          {
            id: "eg_stock",
            label: "Stock banner",
            bannerSourceImage: "assets/banners/demo-stock.png",
            bannerViews: {
              home: { aspect: 16 / 9, scale: 1, x: 0, y: 0 },
              games: { aspect: 3 / 1, scale: 1, x: 0, y: 0 },
              board: { aspect: 21 / 9, scale: 1, x: 0, y: 0 },
            },
          },
        ],
      },
    ],
    extracurricularTasks: [],
    userImageLibrary: [
      {
        id: "uimg_banner1",
        kind: "banner",
        label: "My banner",
        createdAt: 1,
        dataUrl: TINY_PNG,
      },
    ],
  };
}

module.exports = {
  name: "banner-export-import",
  title: "Banner export → import round-trip",
  run() {
    const state = makeFixtureState();

    const full = buildFullExportPayload(state);
    assert.ok(
      full.userImageLibrary[0] && full.userImageLibrary[0].dataUrl === TINY_PNG,
      "full export includes userImageLibrary dataUrl"
    );
    assert.equal(
      findEndgameTask(full.games, "g1", "eg_user").bannerSourceImage,
      "userimg:uimg_banner1",
      "full export keeps userimg ref on task"
    );
    assert.equal(
      findEndgameTask(full.games, "g1", "eg_data").bannerSourceImage,
      TINY_PNG,
      "full export keeps embedded data URL on task"
    );
    assert.equal(
      findEndgameTask(full.games, "g1", "eg_stock").bannerSourceImage,
      "assets/banners/demo-stock.png",
      "full export keeps stock path"
    );

    const restored = roundTripExportImport(state);
    const dataTask = findEndgameTask(restored.games, "g1", "eg_data");
    const userTask = findEndgameTask(restored.games, "g1", "eg_user");
    const stockTask = findEndgameTask(restored.games, "g1", "eg_stock");

    assert.ok(dataTask && dataTask.bannerViews && dataTask.bannerViews.home, "data URL task keeps bannerViews");
    assert.ok(resolveBannerSource(dataTask, restored.userImageLibrary).ok, "data URL banner resolvable after import");
    assert.equal(dataTask.bannerOverlayText, "Data", "overlay text survives import");

    const userResolved = resolveBannerSource(userTask, restored.userImageLibrary);
    assert.ok(userResolved.ok, "userimg banner resolvable after import");
    assert.equal(userResolved.kind, "userimg", "resolves via library");
    assert.equal(userResolved.url, TINY_PNG, "library dataUrl restored");

    const stockResolved = resolveBannerSource(stockTask, restored.userImageLibrary);
    assert.ok(stockResolved.ok, "stock path banner resolvable after import");
    assert.equal(stockResolved.kind, "stock", "stock path kind");
    assert.equal(stockTask.bannerSourceImage, "assets/banners/demo-stock.png", "stock path unchanged");

    // Real user path: Save to My Images → task uses userimg → export → import → gallery resolves.
    assert.equal(countUserImageLibraryBlobs(restored.userImageLibrary), 1, "imported library has blob");
    assert.ok(
      restored.userImageLibrary[0].dataUrl.indexOf("data:") === 0,
      "My Images entry keeps dataUrl after export→import"
    );

    // Slim apply must not wipe in-memory blobs (the post-fix My Images break).
    const afterSlim = applySlimOntoLibrary(state);
    assert.equal(
      countUserImageLibraryBlobs(afterSlim.userImageLibrary),
      1,
      "applying slim onto live library preserves dataUrl blobs"
    );
    assert.ok(
      resolveBannerSource(userTask, afterSlim.userImageLibrary).ok,
      "userimg still resolvable after slim merge"
    );
    assert.equal(
      mergeLoadedUserImageLibrary(
        [{ id: "uimg_banner1", kind: "banner", label: "My banner", createdAt: 1 }],
        state.userImageLibrary
      )[0].dataUrl,
      TINY_PNG,
      "merge fills empty incoming dataUrl from existing"
    );
    assert.equal(
      countUserImageLibraryBlobs(
        normalizeLoadedUserImageLibrary([{ id: "uimg_banner1", kind: "banner", label: "x", createdAt: 1 }])
      ),
      0,
      "normalize alone yields no blobs for slim-shaped entries"
    );

    // Document the old failure mode: reload-from-slim drops embedded banners and library blobs.
    const broken = roundTripExportImport(state, { reloadFromSlim: true });
    const brokenData = findEndgameTask(broken.games, "g1", "eg_data");
    const brokenUser = findEndgameTask(broken.games, "g1", "eg_user");
    assert.ok(!brokenData.bannerSourceImage, "slim reload strips embedded data URL banners");
    assert.ok(
      !resolveBannerSource(brokenUser, broken.userImageLibrary).ok,
      "slim reload leaves userimg refs without library blobs"
    );
    // Stock paths must still survive slim omit (new cloneTaskWithoutImages behavior).
    assert.equal(
      findEndgameTask(broken.games, "g1", "eg_stock").bannerSourceImage,
      "assets/banners/demo-stock.png",
      "slim omit keeps stock path refs"
    );
    assert.equal(
      brokenUser.bannerSourceImage,
      "userimg:uimg_banner1",
      "slim omit keeps userimg refs (even if blob library is omitted)"
    );

    const slim = buildSlimPayload(state);
    assert.ok(
      slim.userImageLibrary[0] && !slim.userImageLibrary[0].dataUrl,
      "slim library omits dataUrl bytes"
    );
    assert.ok(isEmbeddedImageUrl(TINY_PNG), "tiny fixture detects as embedded");
    assert.equal(
      cloneTaskWithoutImages({ bannerSourceImage: "userimg:x" }).bannerSourceImage,
      "userimg:x",
      "cloneTaskWithoutImages keeps userimg ref"
    );
    assert.ok(
      cloneTaskWithoutImages({ bannerSourceImage: TINY_PNG }).bannerSourceImage == null,
      "cloneTaskWithoutImages strips data URLs"
    );

    const core = read("src/01-core.js");
    assert.ok(core.includes("function isEmbeddedImageUrl"), "core defines isEmbeddedImageUrl");
    assert.ok(core.includes("function mergeLoadedUserImageLibrary"), "core merges library blobs");
    assert.ok(
      core.includes("if (storageBackend === \"idb\") return;"),
      "load() must no-op when IndexedDB is active"
    );
    assert.ok(
      core.includes("prevBlobs > inBlobs"),
      "IDB save refuses to persist library blob downgrades"
    );
    assert.ok(
      core.includes("function isSavePayloadImageHollow"),
      "core detects image-less slim payloads"
    );
    assert.ok(
      core.includes("Refusing to seed IndexedDB from an image-less backup"),
      "IDB init refuses to re-seed from slim/no-image backup"
    );
    assert.ok(core.includes("function chooseBootSavePayload"), "core chooses freshest boot save");
    assert.ok(core.includes("savedAt: Date.now()"), "saves stamp savedAt for boot freshness");
    assert.ok(
      core.includes("Do not mark \"Saved\" here") || core.includes("Writers update the indicator only after a durable write succeeds"),
      "flushPendingSave must not eagerly mark non-IDB saves as successful"
    );
    assert.ok(
      core.includes("enterImageLessRecovery") && core.includes("__onLoadedWithoutImages"),
      "slim recovery warns instead of promoting hollow save into IDB"
    );
    assert.ok(
      core.includes("expectedImageBlobsFromMeta() > 0"),
      "cloud upload skips poisoning remote when local images were lost"
    );

    assert.equal(isSavePayloadImageHollow(state), false, "full state not hollow");
    assert.ok(isSavePayloadImageHollow(slim), "slim library shells without dataUrls are hollow");
    assert.equal(countUserImageLibraryBlobs(slim.userImageLibrary), 0, "slim has zero blobs");

    const evicted = decideBootImageWrite({ idbPayload: null, legacyPayload: null, slimPayload: slim });
    assert.equal(evicted.source, "slim");
    assert.equal(evicted.hollow, true);
    assert.equal(evicted.writeIdb, false, "must not re-seed IDB from slim");
    assert.equal(evicted.refuseHollowSeed, true);

    const withLegacy = decideBootImageWrite({
      idbPayload: slim,
      legacyPayload: full,
      slimPayload: slim,
    });
    assert.equal(withLegacy.source, "legacy", "rich localStorage full wins over hollow IDB/slim");
    assert.equal(withLegacy.hollow, false);
    assert.equal(withLegacy.writeIdb, true, "rich recovery may write back to IDB");

    const healthy = decideBootImageWrite({ idbPayload: full, legacyPayload: null, slimPayload: slim });
    assert.equal(healthy.source, "idb");
    assert.equal(healthy.writeIdb, true);

    const olderIdb = Object.assign({}, full, { savedAt: 1000, dataVersion: 1, dailiesCompleted: { g1: 3 } });
    const newerLocal = Object.assign({}, full, { savedAt: 2000, dataVersion: 2, dailiesCompleted: { g1: 4 } });
    const fresherLocal = decideBootImageWrite({
      idbPayload: olderIdb,
      legacyPayload: newerLocal,
      slimPayload: slim,
      priorMeta: { idbBlocked: true },
    });
    assert.equal(fresherLocal.source, "local-fallback", "newer emergency local beats stale IDB");
    assert.equal(fresherLocal.chosen.dailiesCompleted.g1, 4, "keeps newer tallies");
    assert.equal(fresherLocal.writeIdb, true, "may promote newer full local into IDB");

    const blockedNoStamp = decideBootImageWrite({
      idbPayload: Object.assign({}, full, { dailiesCompleted: { g1: 3 } }),
      legacyPayload: Object.assign({}, full, { dailiesCompleted: { g1: 4 } }),
      slimPayload: slim,
      priorMeta: { idbBlocked: true },
    });
    assert.equal(blockedNoStamp.source, "local-fallback", "without stamps, blocked IDB defers to local fallback");
    assert.equal(blockedNoStamp.chosen.dailiesCompleted.g1, 4);

    assert.ok(
      core.includes("userImageLibrary: cloneUserImageLibraryForSave(omitImages)"),
      "buildSavePayload includes userImageLibrary"
    );
    assert.ok(
      /if \(isEmbeddedImageUrl\(c\.bannerSourceImage\)\) delete c\.bannerSourceImage/.test(core),
      "slim clone only strips embedded bannerSourceImage"
    );

    const modals = read("src/02-modals.js");
    assert.ok(
      /settingsImportInput[\s\S]*?applySavePayload\(data,\s*\{\s*isFirstLoad:\s*false\s*\}\)[\s\S]*?save\(\{\s*immediate:\s*true\s*\}\)/.test(
        modals
      ),
      "import must applySavePayload + save (no load() slim reload)"
    );
    assert.ok(
      /settingsImportInput[\s\S]*?applySavePayload\(data[\s\S]*?save\(\{\s*immediate:\s*true\s*\}\)/.test(modals) &&
        !/settingsImportInput[\s\S]*?save\(\{\s*immediate:\s*true\s*\}\)[\s\S]*?\bload\(\)/.test(modals),
      "import must not call load() after save"
    );
    assert.ok(
      /function exportFullBackup\(\)[\s\S]*?JSON\.stringify\(buildSavePayload\(\)\)/.test(modals) &&
        /settingsExportBtn[\s\S]*?exportFullBackup\(\)/.test(modals),
      "export uses full buildSavePayload() (images included)"
    );
    assert.ok(
      /settingsImportInput[\s\S]*?My Images restored/.test(modals),
      "import reports restored My Images blob count"
    );
    assert.ok(
      modals.includes("Only drop the emergency full key after IndexedDB actually accepted the import")
        || modals.includes("if (!idbBlocked)"),
      "import keeps full localStorage backup when IndexedDB write is blocked"
    );
  },
};
