  /**
   * Manual Game8 scan for extracurricular story/event tasks.
   * Does not remove or edit tasks that are already saved.
   */
  const EXTRA_SCAN_PRESET_URLS = {
    hsr: [
      "https://game8.co/games/Honkai-Star-Rail",
      "https://game8.co/games/Honkai-Star-Rail/archives/408749",
    ],
    zzz: [
      "https://game8.co/games/Zenless-Zone-Zero",
      "https://game8.co/games/Zenless-Zone-Zero/archives/633149",
      "https://game8.co/games/Zenless-Zone-Zero/archives/457176",
    ],
    ww: [
      "https://game8.co/games/Wuthering-Waves",
      "https://game8.co/games/Wuthering-Waves/archives/616859",
      "https://game8.co/games/Wuthering-Waves/archives/453473",
    ],
    akendfield: [
      "https://game8.co/games/Arknights-Endfield",
      "https://game8.co/games/Arknights-Endfield/archives/618761",
      "https://game8.co/games/Arknights-Endfield/archives/535443",
    ],
  };

  function extraScanPresetUrls(game) {
    const id = game && game.presetId ? String(game.presetId) : "";
    return (EXTRA_SCAN_PRESET_URLS[id] || []).slice();
  }

  function ensureExtraScan(game) {
    if (!game.extraScan || typeof game.extraScan !== "object") game.extraScan = {};
    const scan = game.extraScan;
    if (typeof scan.enabled !== "boolean") scan.enabled = false;
    if (!Array.isArray(scan.urls)) scan.urls = [];
    scan.urls = scan.urls.map((u) => String(u || "").trim()).filter(Boolean);
    if (scan.enabled && !scan.urls.length) scan.urls = extraScanPresetUrls(game);
    if (!scan.versionLabel) scan.versionLabel = "";
    if (!scan.updateEndDate) scan.updateEndDate = null;
    if (scan.reminderDismissedEndDate != null && !isValidDateStr(scan.reminderDismissedEndDate)) {
      scan.reminderDismissedEndDate = null;
    }
    if (!Array.isArray(scan.hiddenTasks)) scan.hiddenTasks = [];
    if (!scan.sightings || typeof scan.sightings !== "object") scan.sightings = {};
    return scan;
  }

  function extraScanNorm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extraScanCoreLabel(s) {
    return String(s || "")
      .replace(/^◆\s*/, "")
      .replace(/^\d+\.\d+\s+/, "")
      .replace(/^\d+\s+\d+\s+/, "")
      .trim();
  }

  function extraScanLabelsMatch(a, b) {
    if (!a || !b) return false;
    return extraScanNorm(extraScanCoreLabel(a)) === extraScanNorm(extraScanCoreLabel(b));
  }

  function extraScanHiddenEntry(scan, label) {
    const key = extraScanNorm(label);
    if (!key || !scan || !Array.isArray(scan.hiddenTasks)) return null;
    return scan.hiddenTasks.find((entry) => entry && extraScanLabelsMatch(extraScanNorm(entry.label || entry.key), key)) || null;
  }

  function hideExtraScanTask(game, label, opts) {
    const scan = ensureExtraScan(game);
    const key = extraScanNorm(label);
    if (!key) return null;
    let entry = extraScanHiddenEntry(scan, label);
    if (!entry) {
      entry = {
        key: key,
        label: String(label || "").trim() || key,
        note: "",
        recurring: !!(opts && opts.recurring),
        hiddenAt: new Date().toISOString(),
      };
      scan.hiddenTasks.push(entry);
    }
    if (opts && typeof opts.note === "string") entry.note = opts.note;
    if (opts && opts.recurring) entry.recurring = true;
    save();
    return entry;
  }

  function unhideExtraScanTask(game, label) {
    const scan = ensureExtraScan(game);
    const key = extraScanNorm(label);
    scan.hiddenTasks = (scan.hiddenTasks || []).filter(
      (entry) => !(entry && extraScanLabelsMatch(extraScanNorm(entry.label || entry.key), key))
    );
    save();
  }

  function clearExtraScanSighting(game, label) {
    const scan = ensureExtraScan(game);
    if (!scan.sightings || typeof scan.sightings !== "object") return false;
    let removed = false;
    Object.keys(scan.sightings).forEach((key) => {
      const hit = scan.sightings[key];
      if (!hit) {
        delete scan.sightings[key];
        removed = true;
        return;
      }
      if (extraScanLabelsMatch(hit.label || key, label)) {
        delete scan.sightings[key];
        removed = true;
      }
    });
    if (removed) save();
    return removed;
  }

  /** Drop open recurring flags (not hidden entries). Keeps hide-list decisions. */
  function clearExtraScanOpenFlags(game) {
    const scan = ensureExtraScan(game);
    if (!scan.sightings || typeof scan.sightings !== "object") return 0;
    let removed = 0;
    Object.keys(scan.sightings).forEach((key) => {
      const hit = scan.sightings[key];
      if (!hit) {
        delete scan.sightings[key];
        removed += 1;
        return;
      }
      const label = hit.label || key;
      if (extraScanHiddenEntry(scan, label)) return;
      if (!extraScanIsRecurring(scan, label)) return;
      delete scan.sightings[key];
      removed += 1;
    });
    if (removed) save();
    return removed;
  }

  function recordExtraScanSightings(game, tasks, versionLabel) {
    const scan = ensureExtraScan(game);
    const now = new Date().toISOString();
    const ver = String(versionLabel || scan.versionLabel || "").trim();
    (tasks || []).forEach((task) => {
      const display = extraScanCoreLabel(task && task.label);
      const key = extraScanNorm(display);
      if (!key) return;
      const prev = scan.sightings[key] || { label: display, count: 0, versions: [] };
      const versions = Array.isArray(prev.versions) ? prev.versions.slice() : [];
      if (ver && versions.indexOf(ver) === -1) versions.push(ver);
      // Count once per version when possible; otherwise once per scan stamp day.
      const day = now.slice(0, 10);
      const sameDay = prev.lastSeenAt && String(prev.lastSeenAt).slice(0, 10) === day;
      const sameVer = ver && prev.lastVersion && prev.lastVersion === ver;
      let count = Number(prev.count) || 0;
      if (!(sameDay && sameVer)) count += 1;
      scan.sightings[key] = {
        label: String(display || prev.label || key).trim(),
        count: Math.max(count, versions.length),
        lastSeenAt: now,
        lastVersion: ver || prev.lastVersion || "",
        versions: versions.slice(-12),
      };
    });
  }

  function extraScanIsRecurring(scan, label) {
    const key = extraScanNorm(extraScanCoreLabel(label));
    const hit = scan && scan.sightings && scan.sightings[key];
    if (!hit) return false;
    if ((Number(hit.count) || 0) >= 2) return true;
    return Array.isArray(hit.versions) && hit.versions.length >= 2;
  }

  function extraScanUpdateEnded(game) {
    const scan = ensureExtraScan(game);
    if (!scan.enabled || !scan.updateEndDate) return false;
    return getDateStr() >= scan.updateEndDate;
  }

  function extraScanReminderVisible(game) {
    if (!extraScanUpdateEnded(game)) return false;
    const scan = ensureExtraScan(game);
    return scan.reminderDismissedEndDate !== scan.updateEndDate;
  }

  function dismissExtraScanReminder(gameId) {
    const game = getGame(gameId);
    if (!game) return;
    const scan = ensureExtraScan(game);
    if (!scan.updateEndDate) return;
    scan.reminderDismissedEndDate = scan.updateEndDate;
    save();
    renderActiveTab();
  }

  function filterExtraScanProposals(game, tasks) {
    const scan = ensureExtraScan(game);
    const existing = (state.extracurricularTasks || [])
      .filter((t) => t && t.gameId === game.id)
      .map((t) => extraScanNorm(t.label));
    const list = Array.isArray(tasks) ? tasks : [];
    const kept = [];
    const skipped = [];
    const hidden = [];
    list.forEach((task) => {
      const key = extraScanNorm(task.label);
      if (!key) return;
      if (extraScanHiddenEntry(scan, task.label)) {
        hidden.push(task);
        return;
      }
      if (existing.some((have) => extraScanLabelsMatch(have, key))) {
        skipped.push(task);
        return;
      }
      const recurring = extraScanIsRecurring(scan, task.label);
      kept.push(Object.assign({}, task, {
        recurring: recurring,
        // Recurring tasks stay visible but off by default so the person can hide or add.
        checked: recurring ? false : task.checked !== false,
      }));
    });
    kept._skippedExisting = skipped;
    kept._hiddenByUser = hidden;
    return kept;
  }

  function renderExtraScanReminders(parent, onlyGameId) {
    if (!parent) return;
    getAllGames().forEach((game) => {
      if (onlyGameId && game.id !== onlyGameId) return;
      if (!extraScanReminderVisible(game)) return;
      const scan = ensureExtraScan(game);
      const bar = document.createElement("div");
      bar.className = "extra-scan-reminder";
      const text = document.createElement("p");
      text.className = "extra-scan-reminder-text";
      const name = document.createElement("strong");
      name.textContent = game.name || "Game";
      text.appendChild(name);
      text.appendChild(document.createTextNode(
        " update" + (scan.versionLabel ? " " + scan.versionLabel : "") + " ended — scan for the next extracurricular tasks."
      ));
      const actions = document.createElement("div");
      actions.className = "extra-scan-reminder-actions";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-ghost btn-sm";
      btn.textContent = "Scan now";
      btn.addEventListener("click", () => openExtraScanForGame(game.id));
      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.className = "btn btn-ghost btn-sm extra-scan-reminder-dismiss";
      dismiss.setAttribute("aria-label", "Dismiss update reminder for " + (game.name || "this game"));
      dismiss.textContent = "×";
      dismiss.addEventListener("click", () => dismissExtraScanReminder(game.id));
      actions.appendChild(btn);
      actions.appendChild(dismiss);
      bar.appendChild(text);
      bar.appendChild(actions);
      parent.appendChild(bar);
    });
  }

  function closeExtraScanModal() {
    const modal = document.getElementById("extraScanModal");
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function openExtraScanModal(title, bodyNode, actions) {
    const modal = document.getElementById("extraScanModal");
    const titleEl = document.getElementById("extraScanModalTitle");
    const body = document.getElementById("extraScanModalBody");
    const actionRow = document.getElementById("extraScanModalActions");
    if (!modal || !body || !actionRow) return;
    if (titleEl) titleEl.textContent = title || "Update scan";
    body.innerHTML = "";
    if (bodyNode) body.appendChild(bodyNode);
    actionRow.innerHTML = "";
    (actions || []).forEach((action) => actionRow.appendChild(action));
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
  }

  function extraScanStatusNode(message) {
    const p = document.createElement("p");
    p.className = "extra-scan-status";
    p.textContent = message;
    return p;
  }

  async function runExtraScan(game) {
    const scan = ensureExtraScan(game);
    if (!scan.enabled) {
      openExtraScanModal(
        game.name || "Update scan",
        extraScanStatusNode("Turn on Auto task queue for this game under Games → Data, then scan again."),
        [extraScanCloseButton()]
      );
      return;
    }
    const urls = scan.urls.filter(Boolean);
    if (!urls.length) {
      openExtraScanModal(
        game.name || "Update scan",
        extraScanStatusNode("Add at least one page under Games → Data."),
        [extraScanCloseButton()]
      );
      return;
    }
    openExtraScanModal(
      (game.name || "Game") + " — scanning",
      extraScanStatusNode("Reading each event page for " + (game.name || "this game") + " to get start and end dates…"),
      []
    );
    let payload;
    try {
      const res = await fetch("/api/extra-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls }),
      });
      payload = await res.json();
      if (!res.ok || !payload || payload.ok === false) {
        throw new Error((payload && payload.error) || "Scan failed");
      }
    } catch (err) {
      const msg = err && err.message ? err.message : "Scan failed";
      const hint = /failed to fetch|networkerror/i.test(msg)
        ? " Scan updates works in the Windows application and on a local hub. It is not available on the public site."
        : "";
      openExtraScanModal(
        (game.name || "Game") + " — scan failed",
        extraScanStatusNode(msg + hint),
        [extraScanCloseButton()]
      );
      return;
    }
    scan.versionLabel = payload.version || scan.versionLabel || "";
    scan.updateEndDate = payload.updateEndDate || null;
    scan.releasedOn = payload.releasedOn || null;
    scan.lastScanAt = new Date().toISOString();
    recordExtraScanSightings(game, payload.tasks || [], scan.versionLabel);
    save();
    const proposals = filterExtraScanProposals(game, payload.tasks || []);
    showExtraScanReview(game, proposals, payload);
  }

  function extraScanCloseButton() {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-ghost";
    btn.textContent = "Close";
    btn.addEventListener("click", closeExtraScanModal);
    return btn;
  }

  function showExtraScanReview(game, proposals, payload) {
    const wrap = document.createElement("div");
    const intro = document.createElement("p");
    intro.className = "extra-scan-status";
    const ver = payload.version ? "Version " + payload.version : "This update";
    const skipped = (proposals && proposals._skippedExisting) || [];
    const hiddenCount = ((proposals && proposals._hiddenByUser) || []).length;
    const recurringCount = proposals.filter((t) => t && t.recurring).length;
    intro.textContent = proposals.length
      ? ver + " for " + (game.name || "this game") + ". Nothing already saved is removed. Pick what to add. Story tasks stay open (end TBD), start on the update date, and name the banner character in the description. Event tasks use the event name only. Start and end dates are read from each event's own page. The description says login bonus, gameplay, spending, reward bonus, returnee, or character trial."
      : ver + " did not find any new story or event tasks" +
        (skipped.length ? " — matching ones are already in Extracurricular." : " after your latest matching extracurricular task.");
    wrap.appendChild(intro);
    if (skipped.length || hiddenCount || recurringCount) {
      const skipNote = document.createElement("p");
      skipNote.className = "extra-scan-status";
      const storySkip = skipped.filter((t) => t.kind === "STORY").map((t) => t.label).filter(Boolean);
      const eventSkip = skipped.filter((t) => t.kind !== "STORY").length;
      const bits = [];
      if (storySkip.length) bits.push("Already saved story: " + storySkip.join(", "));
      if (eventSkip) bits.push(eventSkip + " event(s) already saved (hidden from this list)");
      if (hiddenCount) bits.push(hiddenCount + " hidden by you (manage in Games → Data)");
      if (recurringCount) bits.push(recurringCount + " flagged as recurring — unchecked by default; use Hide from future scans to stop listing them");
      skipNote.textContent = bits.join(". ") + ".";
      wrap.appendChild(skipNote);
    }
    if (payload.updateEndDate) {
      const endNote = document.createElement("p");
      endNote.className = "extra-scan-status";
      endNote.textContent = "Update window ends " + payload.updateEndDate + ". After that date, Home and Extracurricular show a reminder to scan again.";
      wrap.appendChild(endNote);
    }
    if (payload.warnings && payload.warnings.length) {
      const warn = document.createElement("p");
      warn.className = "extra-scan-status";
      warn.textContent = payload.warnings[0];
      wrap.appendChild(warn);
    }
    const checks = [];
    if (proposals.length) {
      const list = document.createElement("div");
      list.className = "extra-scan-list";
      proposals.forEach((task, index) => {
        const row = document.createElement("div");
        row.className = "extra-scan-item" + (task.recurring ? " extra-scan-item-recurring" : "");
        const pick = document.createElement("label");
        pick.className = "extra-scan-item-pick";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.className = "fill-toggle";
        box.checked = task.checked !== false;
        checks.push({ box, task, index, row });
        const copy = document.createElement("span");
        copy.className = "extra-scan-item-copy";
        const kind = document.createElement("span");
        kind.className = "extra-scan-kind";
        kind.textContent = task.kind === "STORY" ? "STORY" : "EVENT";
        if (task.recurring) {
          const flag = document.createElement("span");
          flag.className = "extra-scan-recurring-flag";
          flag.textContent = "Recurring";
          kind.appendChild(document.createTextNode(" · "));
          kind.appendChild(flag);
        }
        const title = document.createElement("span");
        title.className = "extra-scan-item-title";
        title.textContent = task.label || "Untitled";
        const meta = document.createElement("span");
        meta.className = "extra-scan-item-meta";
        const endBit = task.endDateTBD || !task.endDate ? "end TBD" : "ends " + task.endDate;
        meta.textContent = (task.startDate ? "starts " + task.startDate + " · " : "") + endBit + (task.description ? " · " + task.description : "");
        copy.appendChild(kind);
        copy.appendChild(title);
        copy.appendChild(meta);
        pick.appendChild(box);
        pick.appendChild(copy);
        const hideBtn = document.createElement("button");
        hideBtn.type = "button";
        hideBtn.className = "btn btn-ghost btn-sm extra-scan-hide-btn";
        hideBtn.textContent = "Hide from future scans";
        hideBtn.title = "Hide this label from future scans. Manage notes in Games → Data.";
        hideBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          hideExtraScanTask(game, task.label, { recurring: !!task.recurring });
          row.remove();
          const at = checks.findIndex((c) => c.row === row);
          if (at >= 0) checks.splice(at, 1);
          if (!checks.length) {
            const empty = document.createElement("p");
            empty.className = "extra-scan-status";
            empty.textContent = "All remaining items were hidden. You can restore them in Games → Data.";
            list.replaceWith(empty);
          }
        });
        row.appendChild(pick);
        row.appendChild(hideBtn);
        list.appendChild(row);
      });
      wrap.appendChild(list);
    }
    const actions = [extraScanCloseButton()];
    if (proposals.length) {
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn";
      addBtn.textContent = "Add selected";
      addBtn.addEventListener("click", () => {
        const chosen = checks.filter((row) => row.box.checked && row.box.isConnected).map((row) => row.task);
        if (!chosen.length) return;
        commitExtraScanTasks(game, chosen);
        closeExtraScanModal();
      });
      actions.push(addBtn);
    }
    openExtraScanModal((game.name || "Game") + " — found tasks", wrap, actions);
  }

  function commitExtraScanTasks(game, tasks) {
    state.extracurricularTasks = state.extracurricularTasks || [];
    const stamp = Date.now();
    tasks.forEach((task, i) => {
      const endTbd = task.endDateTBD !== false || !task.endDate;
      state.extracurricularTasks.push({
        id: "ex_" + stamp + "_" + i,
        label: task.label,
        startDate: task.startDate || getDateStr(),
        endDateTBD: endTbd,
        endDate: endTbd ? null : task.endDate,
        endTime: endTbd ? undefined : "23:59",
        description: task.description || null,
        gameId: game.id,
        bannerOverlayText: task.kind === "STORY" ? "STORY" : "EVENT",
        bannerOverlayTextSize: 3,
      });
    });
    save();
    renderActiveTab();
  }

  function openExtraScanForGame(gameId) {
    const game = getGame(gameId);
    if (!game) return;
    runExtraScan(game);
  }

  function openExtraScanGamePicker() {
    const games = getAllGames();
    const wrap = document.createElement("div");
    const intro = document.createElement("p");
    intro.className = "extra-scan-status";
    intro.textContent = extraScanRunsHere()
      ? "Pick a game. The scan reads that game’s pages and only adds tasks you check."
      : "Scan updates is not available on the public site. It works in the Windows application and on a local hub. Pick a game. The scan only adds tasks you check.";
    wrap.appendChild(intro);
    if (!games.length) {
      wrap.appendChild(extraScanStatusNode("Add a game first."));
      openExtraScanModal("Scan updates", wrap, [extraScanCloseButton()]);
      return;
    }
    const list = document.createElement("div");
    list.className = "extra-scan-game-list";
    games.forEach((game) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-ghost extra-scan-game-btn";
      const scan = ensureExtraScan(game);
      btn.textContent = (game.name || "Game") + (scan.enabled ? "" : " — queue off");
      btn.addEventListener("click", () => openExtraScanForGame(game.id));
      list.appendChild(btn);
    });
    wrap.appendChild(list);
    openExtraScanModal("Scan updates", wrap, [extraScanCloseButton()]);
  }

  function extraScanRunsHere() {
    return typeof isLocalHubHost === "function" && isLocalHubHost();
  }

  function describeExtraScanButton(btn, note) {
    if (extraScanRunsHere()) {
      btn.title = "Reads the pages you set and lets you choose new extracurricular tasks to add.";
      if (note) note.hidden = true;
      return;
    }
    btn.title = "Scan updates is not available on the public site. It works in the Windows application and on a local hub.";
    if (note) {
      note.hidden = false;
      note.textContent = "Windows app or local hub";
    }
  }

  function appendExtraScanCurrencySettings(content, game) {
    const scan = ensureExtraScan(game);
    const row = document.createElement("div");
    row.className = "endgame-currency-row endgame-currency-row-with-desc";
    const label = document.createElement("label");
    label.textContent = "Auto task queue";
    const info = document.createElement("span");
    info.className = "currency-info-icon";
    info.title = "Off by default. When on, a manual scan can propose new story and event tasks from the pages below. Saved tasks are never removed.";
    info.setAttribute("aria-label", "More information");
    info.textContent = "ⓘ";
    label.appendChild(info);
    row.appendChild(label);
    const inner = document.createElement("div");
    inner.className = "endgame-currency-row-inner";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.className = "settings-toggle";
    toggle.checked = !!scan.enabled;
    toggle.setAttribute("aria-label", "Auto task queue");
    const desc = document.createElement("span");
    desc.className = "endgame-currency-desc";
    desc.textContent = "Manual scan. It works in the Windows application and on a local hub. It is not available on the public site. On arms the update-ended reminder and lets Scan updates create new extracurricular tasks.";
    inner.appendChild(toggle);
    inner.appendChild(desc);
    row.appendChild(inner);
    content.appendChild(row);

    const pagesWrap = document.createElement("div");
    pagesWrap.className = "extra-scan-urls";
    pagesWrap.hidden = !scan.enabled;

    function paintUrls() {
      pagesWrap.innerHTML = "";
      const hint = document.createElement("p");
      hint.className = "endgame-currency-desc extra-scan-url-hint";
      hint.textContent = "Pages to compare. The scan combines them. Game roots also follow that page’s current version and events links.";
      pagesWrap.appendChild(hint);
      const list = scan.urls.length ? scan.urls.slice() : [""];
      list.forEach((url, index) => {
        const line = document.createElement("div");
        line.className = "extra-scan-url-row";
        const input = document.createElement("input");
        input.type = "url";
        input.placeholder = "https://…";
        input.value = url;
        input.setAttribute("aria-label", "Scan page " + (index + 1));
        input.addEventListener("change", () => {
          scan.urls[index] = input.value.trim();
          scan.urls = scan.urls.filter(Boolean);
          save();
          paintUrls();
        });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "btn btn-ghost btn-sm";
        remove.textContent = "Remove";
        remove.addEventListener("click", () => {
          scan.urls.splice(index, 1);
          save();
          paintUrls();
        });
        line.appendChild(input);
        line.appendChild(remove);
        pagesWrap.appendChild(line);
      });
      const add = document.createElement("button");
      add.type = "button";
      add.className = "btn btn-ghost btn-sm";
      add.textContent = "Add page";
      add.addEventListener("click", () => {
        scan.urls.push("");
        save();
        paintUrls();
      });
      pagesWrap.appendChild(add);
    }

    toggle.addEventListener("change", () => {
      scan.enabled = toggle.checked;
      if (scan.enabled && !scan.urls.filter(Boolean).length) {
        scan.urls = extraScanPresetUrls(game);
      }
      save();
      pagesWrap.hidden = !scan.enabled;
      paintUrls();
      renderActiveTab();
    });
    paintUrls();
    content.appendChild(pagesWrap);

    const hideSection = document.createElement("div");
    hideSection.className = "extra-scan-hidden-section";
    const hideHead = document.createElement("div");
    hideHead.className = "endgame-currency-row endgame-currency-row-with-desc";
    const hideLabel = document.createElement("label");
    hideLabel.textContent = "Hidden from scan";
    const hideInfo = document.createElement("span");
    hideInfo.className = "currency-info-icon";
    hideInfo.title = "Labels you chose not to show in future Scan updates. Recurring events are flagged after they appear across scans. Notes are for you only.";
    hideInfo.setAttribute("aria-label", "More information");
    hideInfo.textContent = "ⓘ";
    hideLabel.appendChild(hideInfo);
    hideHead.appendChild(hideLabel);
    const hideDesc = document.createElement("span");
    hideDesc.className = "endgame-currency-desc";
    hideDesc.textContent = "Stop listing a task in future scans, and keep an optional note. Recurring names are flagged when the same label shows up again.";
    hideHead.appendChild(hideDesc);
    hideSection.appendChild(hideHead);

    const hideList = document.createElement("div");
    hideList.className = "extra-scan-hidden-list";
    hideSection.appendChild(hideList);

    function paintHidden() {
      ensureExtraScan(game);
      hideList.innerHTML = "";
      const hidden = (scan.hiddenTasks || []).slice().sort((a, b) =>
        String(a.label || a.key || "").localeCompare(String(b.label || b.key || ""), undefined, { sensitivity: "base" })
      );
      const recurringOpen = Object.keys(scan.sightings || {})
        .map((key) => {
          const hit = scan.sightings[key];
          if (!hit) return null;
          const label = hit.label || key;
          if (!extraScanIsRecurring(scan, label)) return null;
          if (extraScanHiddenEntry(scan, label)) return null;
          return hit;
        })
        .filter(Boolean)
        .sort((a, b) => String(a.label || "").localeCompare(String(b.label || ""), undefined, { sensitivity: "base" }));

      if (!hidden.length && !recurringOpen.length) {
        const empty = document.createElement("p");
        empty.className = "endgame-currency-desc extra-scan-hidden-empty";
        empty.textContent = "Nothing hidden yet. After a few scans, recurring names show up here so you can hide them.";
        hideList.appendChild(empty);
        return;
      }

      if (recurringOpen.length) {
        const subRow = document.createElement("div");
        subRow.className = "extra-scan-hidden-subrow";
        const sub = document.createElement("p");
        sub.className = "endgame-currency-desc extra-scan-hidden-sub";
        sub.textContent = "Seen across scans — not hidden yet";
        const clearAll = document.createElement("button");
        clearAll.type = "button";
        clearAll.className = "btn btn-ghost btn-sm";
        clearAll.textContent = "Clear all flags";
        clearAll.title = "Remove these recurring flags without hiding the names from future scans. Saves space; they can flag again if they keep returning.";
        clearAll.addEventListener("click", () => {
          clearExtraScanOpenFlags(game);
          paintHidden();
        });
        subRow.appendChild(sub);
        subRow.appendChild(clearAll);
        hideList.appendChild(subRow);
        recurringOpen.forEach((hit) => {
          const row = document.createElement("div");
          row.className = "extra-scan-hidden-row extra-scan-hidden-row-suggest";
          const main = document.createElement("div");
          main.className = "extra-scan-hidden-main";
          const name = document.createElement("div");
          name.className = "extra-scan-hidden-name";
          name.textContent = hit.label || "Untitled";
          const meta = document.createElement("div");
          meta.className = "extra-scan-hidden-meta";
          const n = Number(hit.count) || 0;
          const vers = Array.isArray(hit.versions) ? hit.versions.length : 0;
          meta.textContent = "Recurring · seen " + n + " time" + (n === 1 ? "" : "s") +
            (vers ? " across " + vers + " version" + (vers === 1 ? "" : "s") : "");
          const note = document.createElement("textarea");
          note.className = "extra-scan-hidden-note";
          note.rows = 2;
          note.placeholder = "Note (optional) — e.g. login bonus, permanent mode";
          note.value = hit.note || "";
          note.setAttribute("aria-label", "Note for " + (hit.label || "recurring task"));
          note.addEventListener("change", () => {
            hit.note = note.value;
            save();
          });
          main.appendChild(name);
          main.appendChild(meta);
          main.appendChild(note);
          const actions = document.createElement("div");
          actions.className = "extra-scan-hidden-actions";
          const hide = document.createElement("button");
          hide.type = "button";
          hide.className = "btn btn-ghost btn-sm";
          hide.textContent = "Hide from future scans";
          hide.addEventListener("click", () => {
            hideExtraScanTask(game, hit.label, {
              recurring: true,
              note: String(note.value || hit.note || ""),
            });
            paintHidden();
          });
          const clear = document.createElement("button");
          clear.type = "button";
          clear.className = "btn btn-ghost btn-sm";
          clear.textContent = "Clear flag";
          clear.title = "Forget this recurring flag without hiding the name. It can show up again after later scans.";
          clear.addEventListener("click", () => {
            clearExtraScanSighting(game, hit.label);
            paintHidden();
          });
          actions.appendChild(hide);
          actions.appendChild(clear);
          row.appendChild(main);
          row.appendChild(actions);
          hideList.appendChild(row);
        });
      }

      if (hidden.length) {
        if (recurringOpen.length) {
          const sub = document.createElement("p");
          sub.className = "endgame-currency-desc extra-scan-hidden-sub";
          sub.textContent = "Hidden from future scans";
          hideList.appendChild(sub);
        }
        hidden.forEach((entry) => {
          const row = document.createElement("div");
          row.className = "extra-scan-hidden-row";
          const main = document.createElement("div");
          main.className = "extra-scan-hidden-main";
          const name = document.createElement("div");
          name.className = "extra-scan-hidden-name";
          name.textContent = entry.label || entry.key || "Untitled";
          if (entry.recurring) {
            const flag = document.createElement("span");
            flag.className = "extra-scan-recurring-flag";
            flag.textContent = "Recurring";
            name.appendChild(document.createTextNode(" "));
            name.appendChild(flag);
          }
          const note = document.createElement("textarea");
          note.className = "extra-scan-hidden-note";
          note.rows = 2;
          note.placeholder = "Note (optional) — e.g. login bonus, permanent mode";
          note.value = entry.note || "";
          note.setAttribute("aria-label", "Note for " + (entry.label || "hidden task"));
          note.addEventListener("change", () => {
            entry.note = note.value;
            save();
          });
          main.appendChild(name);
          main.appendChild(note);
          const restore = document.createElement("button");
          restore.type = "button";
          restore.className = "btn btn-ghost btn-sm";
          restore.textContent = "Show again";
          restore.addEventListener("click", () => {
            unhideExtraScanTask(game, entry.label || entry.key);
            paintHidden();
          });
          row.appendChild(main);
          row.appendChild(restore);
          hideList.appendChild(row);
        });
      }
    }

    paintHidden();
    content.appendChild(hideSection);
  }

  function initExtraScanModal() {
    const modal = document.getElementById("extraScanModal");
    const closeBtn = document.getElementById("extraScanModalClose");
    if (!modal) return;
    modal.addEventListener("click", (e) => {
      if (e.target && e.target.getAttribute && e.target.getAttribute("data-close") === "true") closeExtraScanModal();
    });
    if (closeBtn) closeBtn.addEventListener("click", closeExtraScanModal);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal && !modal.hidden) closeExtraScanModal();
    });
  }
