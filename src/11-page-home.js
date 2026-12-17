  function renderHome() {
    const container = document.getElementById("homeContainer");
    if (!container) return;
    container.innerHTML = "";
    renderBackupReminder(container);
    if (typeof renderExtraScanReminders === "function") renderExtraScanReminders(container);
    const games = getAllGames();
    if (!games.length) {
      renderHomeFirstGame(container);
      return;
    }
    const todayStr = getDateStr();
    const now = getSimulatedNow();
    const dDone = games.filter((g) => g.dailies && (state.completionByDate[getDailyPeriodDateStr(g, now)] || {}).dailies?.includes(g.id)).length;
    const dTotal = Math.max(1, games.filter((g) => g.dailies).length);

    // DWE checklist: incomplete first (by due date), completed at end
    const checklistItems = [];
    games.forEach((game, gameIdx) => {
      if (game.dailies) {
        const periodStr = getDailyPeriodDateStr(game, now);
        const completed = (state.completionByDate[periodStr] || {}).dailies?.includes(game.id);
        checklistItems.push({
          type: "dailies",
          key: game.id,
          gameId: game.id,
          taskId: null,
          label: (game.name || game.id),
          dueMs: now.getTime() + getDailyTimeRemainingMs(game, now),
          gameOrder: gameIdx,
          taskOrder: 0,
          completed
        });
      }
      (game.weeklies || []).forEach((task, taskIdx) => {
        if (isWeeklyOnHomeChecklist(task, now, game)) {
          const key = game.id + "." + (task.id || task.label);
          const remMs = getWeeklyTimeRemainingMs(task, now, game);
          checklistItems.push({
            type: "weeklies",
            key,
            gameId: game.id,
            taskId: task.id || task.label,
            label: (game.name || game.id) + " — " + (task.label || "Weekly"),
            // Awaiting restart / TBD have no due clock — pin after dated incomplete tasks.
            dueMs: task.manualAwaitingRestart || remMs == null
              ? Number.POSITIVE_INFINITY
              : now.getTime() + remMs,
            gameOrder: gameIdx,
            taskOrder: taskIdx,
            completed: isWeeklyCompletedInCurrentCycle(key, todayStr)
          });
        }
      });
      (game.endgame || []).forEach((task, taskIdx) => {
        if (isEndgameOnHomeChecklist(task, now, game)) {
          const key = game.id + "." + (task.id || task.label);
          const remMs = getEndgameTimeRemainingMs(task, now, game);
          checklistItems.push({
            type: "endgame",
            key,
            gameId: game.id,
            taskId: task.id || task.label,
            label: (game.name || game.id) + " — " + (task.label || "Endgame"),
            dueMs: task.manualAwaitingRestart || remMs == null
              ? Number.POSITIVE_INFINITY
              : now.getTime() + remMs,
            gameOrder: gameIdx,
            taskOrder: taskIdx,
            completed: isEndgameCompletedInCurrentCycle(key, todayStr)
          });
        }
      });
    });
    const sortItems = (a, b) => {
      if (a.completed !== b.completed) return (a.completed ? 1 : 0) - (b.completed ? 1 : 0);
      if (a.dueMs !== b.dueMs) return a.dueMs - b.dueMs;
      if (a.gameOrder !== b.gameOrder) return a.gameOrder - b.gameOrder;
      return a.taskOrder - b.taskOrder;
    };
    const dailiesItems = checklistItems.filter((i) => i.type === "dailies").sort(sortItems);
    const weekliesItems = checklistItems.filter((i) => i.type === "weeklies").sort(sortItems);
    const endgameItems = checklistItems.filter((i) => i.type === "endgame").sort(sortItems);

    const wTotal = Math.max(1, weekliesItems.length);
    const wDone = weekliesItems.filter((item) => item.completed).length;
    const eTotal = Math.max(1, endgameItems.length);
    const eDone = endgameItems.filter((item) => item.completed).length;

    const section = document.createElement("div");
    section.className = "home-dwe-progress";
    const heading = document.createElement("p");
    heading.className = "home-welcome";
    heading.textContent = "Today's progress";
    section.appendChild(heading);

    const barsWrap = document.createElement("div");
    barsWrap.className = "home-dwe-bars";

    function addBar(label, done, total) {
      const block = document.createElement("div");
      block.className = "home-dwe-bar-block";
      const title = document.createElement("div");
      title.className = "home-dwe-bar-label";
      title.textContent = label + " " + done + "/" + total;
      block.appendChild(title);
      const track = document.createElement("div");
      track.className = "home-dwe-bar-track";
      const fill = document.createElement("div");
      fill.className = "home-dwe-bar-fill";
      fill.style.width = total ? (100 * done / total) + "%" : "0%";
      track.appendChild(fill);
      block.appendChild(track);
      barsWrap.appendChild(block);
    }

    addBar("Dailies", dDone, dTotal);
    addBar("Weeklies", wDone, wTotal);
    addBar("Endgame", eDone, eTotal);

    section.appendChild(barsWrap);
    container.appendChild(section);

    const extracurricularItems = (state.extracurricularTasks || []).filter((task) => {
      if (isExtracurricularArchived(task)) return false;
      if (!task.startDate) return false;
      if (todayStr < task.startDate) return false;
      if (task.endDateTBD) return true;
      if (!task.endDate) return true;
      return todayStr <= task.endDate;
    }).sort((a, b) => {
      const aTbd = !!a.endDateTBD || !a.endDate;
      const bTbd = !!b.endDateTBD || !b.endDate;
      if (aTbd !== bTbd) return aTbd ? 1 : -1;
      if (aTbd) return 0;
      const aEnd = (a.endDate || "").localeCompare(b.endDate || "");
      if (aEnd !== 0) return aEnd;
      return (state.extracurricularCompleted[a.id] ? 1 : 0) - (state.extracurricularCompleted[b.id] ? 1 : 0);
    });

    function renderChecklistGrid(items, typeLabel, type) {
      const section = document.createElement("div");
      section.className = "home-dwe-checklist-section";
      const heading = document.createElement("p");
      heading.className = "home-dwe-checklist-section-title";
      heading.textContent = typeLabel;
      section.appendChild(heading);
      const scroll = document.createElement("div");
      scroll.className = "home-dwe-checklist-scroll";
      const grid = document.createElement("div");
      grid.className = "task-grid";
      grid.setAttribute("data-type", type);

      if (type === "extracurricular") {
        items.forEach((task) => {
          const card = buildExtracurricularTaskItemForHome(task, "div");
          grid.appendChild(card);
        });
      } else if (type === "dailies") {
        items.forEach((item) => {
          const game = getGame(item.gameId);
          if (game) grid.appendChild(buildDailyTaskItem(game, "div"));
        });
        requestAnimationFrame(() => {
          syncHomeDailyCardSizes(grid);
          markChecklistScrollFade(grid.closest(".home-dwe-checklist-scroll"));
          grid.querySelectorAll("img").forEach((img) => {
            if (img.complete) return;
            img.addEventListener("load", () => syncHomeDailyCardSizes(grid), { once: true });
          });
        });
        if (!window.__homeDailyResizeBound) {
          window.__homeDailyResizeBound = true;
          let resizeTimer = 0;
          window.addEventListener("resize", () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
              document.querySelectorAll(".home-dwe-checklist-scroll .task-grid[data-type=\"dailies\"]").forEach((g) => {
                syncHomeDailyCardSizes(g);
              });
              document.querySelectorAll(".home-dwe-checklist-scroll").forEach((scroll) => markChecklistScrollFade(scroll));
            }, 100);
          });
        }
      } else if (type === "weeklies") {
        items.forEach((item) => {
          const game = getGame(item.gameId);
          const task = game && (game.weeklies || []).find((t) => (t.id || t.label) === item.taskId);
          if (game && task) {
            grid.appendChild(buildWeeklyTaskItem(game, task, "div", { surface: "home" }));
          }
        });
      } else if (type === "endgame") {
        items.forEach((item) => {
          const game = getGame(item.gameId);
          const task = game && (game.endgame || []).find((t) => (t.id || t.label) === item.taskId);
          if (game && task) {
            grid.appendChild(buildEndgameTaskItem(game, task, "div", { surface: "home" }));
          }
        });
      }

      if (grid.children.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.style.gridColumn = "1 / -1";
        empty.textContent = "No tasks in this category.";
        grid.appendChild(empty);
      }
      scroll.appendChild(grid);
      section.appendChild(scroll);
      markChecklistScrollFade(scroll);
      return section;
    }

    const checklistWrap = document.createElement("div");
    checklistWrap.className = "home-dwe-checklist-wrap";
    const checklistHeading = document.createElement("div");
    checklistHeading.className = "home-checklist-heading";
    const checklistTitle = document.createElement("span");
    checklistTitle.className = "home-welcome";
    checklistTitle.textContent = "Checklist";
    checklistHeading.appendChild(checklistTitle);
    const infoIcon = document.createElement("span");
    infoIcon.className = "home-checklist-info-icon";
    infoIcon.setAttribute("aria-label", "Information");
    infoIcon.title = "Tasks are ordered by due date (earliest first). Completed tasks move to the end of each list.";
    infoIcon.innerHTML = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4M12 8h.01\"/></svg>";
    checklistHeading.appendChild(infoIcon);
    checklistWrap.appendChild(checklistHeading);
    checklistWrap.appendChild(renderChecklistGrid(extracurricularItems, "Extracurricular", "extracurricular"));
    checklistWrap.appendChild(renderChecklistGrid(dailiesItems, "Dailies", "dailies"));
    checklistWrap.appendChild(renderChecklistGrid(weekliesItems, "Weeklies", "weeklies"));
    checklistWrap.appendChild(renderChecklistGrid(endgameItems, "Endgame", "endgame"));
    container.appendChild(checklistWrap);
  }

  function markChecklistScrollFade(scroll) {
    if (!scroll) return;
    const apply = () => {
      const more = scroll.scrollWidth - scroll.clientWidth - scroll.scrollLeft > 12;
      scroll.classList.toggle("can-scroll-more", more);
    };
    apply();
    if (!scroll.dataset.fadeBound) {
      scroll.dataset.fadeBound = "1";
      scroll.addEventListener("scroll", apply, { passive: true });
    }
    requestAnimationFrame(apply);
  }

  function renderHomeFirstGame(container) {
    const panel = document.createElement("section");
    panel.className = "home-first-game";
    const title = document.createElement("h3");
    title.className = "home-first-game-title";
    title.textContent = "Pick a game to start";
    panel.appendChild(title);
    const note = document.createElement("p");
    note.className = "home-first-game-note";
    note.textContent = "Choose a preset and its daily, weekly, and endgame tasks are ready to check off.";
    panel.appendChild(note);
    const list = document.createElement("div");
    list.className = "home-first-game-list";
    const presets = typeof GAME_PRESETS !== "undefined" && Array.isArray(GAME_PRESETS) ? GAME_PRESETS : [];
    const server = state.primaryServer && ["america", "asia", "europe"].indexOf(state.primaryServer) !== -1
      ? state.primaryServer
      : "america";
    presets.forEach((preset) => {
      if (!preset || !preset.id) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "home-first-game-btn";
      const iconPath = typeof resolvePresetIconPath === "function"
        ? resolvePresetIconPath({ id: preset.id, presetId: preset.id, iconStockId: preset.iconStockId })
        : "";
      if (iconPath) {
        const img = document.createElement("img");
        img.className = "home-first-game-icon";
        img.alt = "";
        img.draggable = false;
        img.src = typeof resolveStockBannerUrl === "function" ? resolveStockBannerUrl(iconPath) : iconPath;
        btn.appendChild(img);
      }
      const label = document.createElement("span");
      label.textContent = preset.name || preset.id;
      btn.appendChild(label);
      btn.addEventListener("click", () => {
        addGame(preset.name || "New game", { ...preset, presetId: preset.id, server: server });
      });
      list.appendChild(btn);
    });
    const custom = document.createElement("button");
    custom.type = "button";
    custom.className = "home-first-game-btn home-first-game-custom";
    custom.textContent = "Custom game";
    custom.addEventListener("click", () => {
      if (typeof openGameModal === "function") openGameModal();
    });
    list.appendChild(custom);
    panel.appendChild(list);
    container.appendChild(panel);
  }

  function renderBackupReminder(container) {
    const when = typeof getLastFullExportAt === "function" ? getLastFullExportAt() : "";
    const stamp = typeof formatFullExportStamp === "function" ? formatFullExportStamp(when) : (when || "No full export yet");
    const warn = typeof imagesLiveOnlyInBrowser === "function" && imagesLiveOnlyInBrowser();
    const bar = document.createElement("div");
    bar.className = warn ? "backup-reminder backup-reminder-warn" : "backup-reminder";
    const text = document.createElement("p");
    text.className = "backup-reminder-text";
    text.textContent = warn
      ? "My Images are only in this browser. Export a full backup so they are not lost if the browser clears storage. Last full export: " + stamp + "."
      : "Last full export: " + stamp + ".";
    bar.appendChild(text);
    if (warn) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-add btn-sm";
      btn.textContent = "Export data";
      btn.addEventListener("click", () => {
        if (typeof exportFullBackup === "function") exportFullBackup();
      });
      bar.appendChild(btn);
    }
    container.appendChild(bar);
  }

