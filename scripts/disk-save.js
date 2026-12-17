"use strict";

/**
 * Full tracker save on disk (outside the browser quota).
 * Used by the local hub and the desktop window. Image bytes stay in this file.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

function profileSaveDir() {
  const base = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(base, "Gacha Tracker");
}

function localAppDataDir() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(base, "Gacha Tracker");
}

function existingSaveDir() {
  return path.join("C:\\", "Gacha Tracker");
}

function hasSaveFile(dir) {
  try {
    const st = fs.statSync(path.join(dir, "save.json"));
    return st.isFile() && st.size > 0;
  } catch (_) {
    return false;
  }
}

function defaultSaveDir() {
  if (process.platform !== "win32") return path.join(os.homedir(), "Gacha Tracker");
  // This PC already uses C:\Gacha Tracker. Everyone else gets a folder Windows allows the app to create.
  if (hasSaveFile(existingSaveDir())) return existingSaveDir();
  return localAppDataDir();
}

let profileSaveImported = false;

/** Copy a save that still lives in the user profile onto Local Disk (C:). */
function importProfileSave(dir) {
  if (profileSaveImported || process.env.GACHA_DISK_DIR) return;
  profileSaveImported = true;
  const from = path.join(profileSaveDir(), "save.json");
  const to = path.join(dir, "save.json");
  if (path.resolve(from) === path.resolve(to)) return;
  let fromStat;
  try {
    fromStat = fs.statSync(from);
  } catch (_) {
    return;
  }
  if (!fromStat.isFile() || fromStat.size <= 0) return;
  let toStat = null;
  try {
    toStat = fs.statSync(to);
  } catch (_) {}
  if (toStat && toStat.isFile() && toStat.size > 0 && toStat.mtimeMs >= fromStat.mtimeMs) return;
  fs.mkdirSync(dir, { recursive: true });
  const tmp = to + ".migrating";
  fs.copyFileSync(from, tmp);
  const copied = fs.statSync(tmp);
  if (copied.size !== fromStat.size) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw new Error("Could not copy the save onto " + dir);
  }
  fs.renameSync(tmp, to);
}

function saveDir() {
  if (process.env.GACHA_DISK_DIR) return process.env.GACHA_DISK_DIR;
  const dir = defaultSaveDir();
  importProfileSave(dir);
  return dir;
}

function saveFile() {
  return path.join(saveDir(), "save.json");
}

function countBlobs(library) {
  let n = 0;
  (library || []).forEach((entry) => {
    if (entry && typeof entry.dataUrl === "string" && entry.dataUrl.indexOf("data:") === 0) n++;
  });
  return n;
}

function isHollow(payload) {
  if (!payload || typeof payload !== "object") return false;
  const lib = Array.isArray(payload.userImageLibrary) ? payload.userImageLibrary : [];
  if (lib.length > 0 && countBlobs(lib) === 0) return true;
  return false;
}

/** Keep pixel bytes already on disk when a light save omits them. */
function mergeImageLibraries(incomingRaw, existingRaw) {
  let incoming;
  let existing;
  try {
    incoming = JSON.parse(incomingRaw);
  } catch (_) {
    throw new Error("Invalid save JSON");
  }
  try {
    existing = existingRaw ? JSON.parse(existingRaw) : null;
  } catch (_) {
    existing = null;
  }
  if (!existing) {
    if (isHollow(incoming)) throw new Error("Refusing to seed disk save from an image-less backup");
    return JSON.stringify(incoming);
  }
  const prevLib = Array.isArray(existing.userImageLibrary) ? existing.userImageLibrary : [];
  const nextLib = Array.isArray(incoming.userImageLibrary) ? incoming.userImageLibrary : [];
  if (countBlobs(prevLib) > countBlobs(nextLib)) {
    const prevById = new Map();
    prevLib.forEach((entry) => {
      if (entry && entry.id) prevById.set(entry.id, entry);
    });
    incoming.userImageLibrary = nextLib.map((entry) => {
      if (!entry) return entry;
      if (typeof entry.dataUrl === "string" && entry.dataUrl.indexOf("data:") === 0) return entry;
      const prev = prevById.get(entry.id);
      if (prev && typeof prev.dataUrl === "string" && prev.dataUrl.indexOf("data:") === 0) {
        return Object.assign({}, entry, { dataUrl: prev.dataUrl });
      }
      return entry;
    });
    if (countBlobs(incoming.userImageLibrary) < countBlobs(prevLib) && nextLib.length === 0) {
      incoming.userImageLibrary = prevLib;
    }
  }
  return JSON.stringify(incoming);
}

function readSave() {
  try {
    const text = fs.readFileSync(saveFile(), "utf8");
    if (!text) return null;
    JSON.parse(text);
    return text;
  } catch (_) {
    return null;
  }
}

function statSave() {
  const file = saveFile();
  const dir = saveDir();
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { path: file, dir: dir, exists: false, bytes: 0 };
    return { path: file, dir: dir, exists: true, bytes: st.size, modifiedAt: st.mtime.toISOString() };
  } catch (_) {
    return { path: file, dir: dir, exists: false, bytes: 0 };
  }
}

function openSave(target) {
  const info = statSave();
  try {
    fs.mkdirSync(info.dir, { recursive: true });
  } catch (_) {}
  if (target === "file" && !info.exists) {
    return Object.assign({ ok: false, error: "No save file yet" }, info);
  }
  const openPath = target === "file" ? info.path : info.exists ? info.path : info.dir;
  if (process.platform === "win32") {
    if (target === "file") {
      spawn("cmd.exe", ["/d", "/s", "/c", "start", "", openPath], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      }).unref();
    } else if (info.exists) {
      spawn("explorer.exe", ["/select," + info.path], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("explorer.exe", [info.dir], { detached: true, stdio: "ignore" }).unref();
    }
  } else {
    const opener = process.platform === "darwin" ? "open" : "xdg-open";
    const args = target === "reveal" && info.exists && process.platform === "darwin" ? ["-R", info.path] : [openPath];
    spawn(opener, args, { detached: true, stdio: "ignore" }).unref();
  }
  return Object.assign({ ok: true, opened: target === "file" ? "file" : "reveal" }, statSave());
}

function writeSave(raw) {
  const dir = saveDir();
  fs.mkdirSync(dir, { recursive: true });
  const prev = readSave();
  const next = mergeImageLibraries(String(raw || ""), prev);
  const tmp = saveFile() + ".tmp";
  fs.writeFileSync(tmp, next);
  fs.renameSync(tmp, saveFile());
  return { path: saveFile(), bytes: Buffer.byteLength(next) };
}

module.exports = {
  saveDir,
  saveFile,
  readSave,
  statSave,
  openSave,
  writeSave,
  mergeImageLibraries,
  countBlobs,
};
