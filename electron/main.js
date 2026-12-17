"use strict";

/**
 * Desktop window for Gacha Tracker.
 * An existing save at C:\Gacha Tracker stays there.
 * A new install uses %LOCALAPPDATA%\Gacha Tracker, which the app can create.
 */

const { app, BrowserWindow, shell } = require("electron");
const http = require("http");
const path = require("path");
const { startServer } = require("../scripts/dev-server");

const APP_ICON = path.join(__dirname, "..", "assets", "icon.png");

const PREFERRED_PORT = Number(process.env.PORT) || 4000;
let appPort = 0;

function diskEndpointUp(port) {
  return new Promise((resolve) => {
    const req = http.get("http://127.0.0.1:" + port + "/api/disk-save", (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureServer() {
  if (await diskEndpointUp(PREFERRED_PORT)) return PREFERRED_PORT;
  const first = await startServer(PREFERRED_PORT);
  if (!first.reused) return PREFERRED_PORT;
  for (let port = PREFERRED_PORT + 1; port < PREFERRED_PORT + 20; port++) {
    const started = await startServer(port);
    if (!started.reused) return port;
  }
  console.error("Could not open a local port for Gacha Tracker.");
  return 0;
}

function isLocalAppUrl(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    return parsed.protocol === "http:" && (host === "127.0.0.1" || host === "localhost" || host === "[::1]");
  } catch (_) {
    return false;
  }
}

function attachLinkHandler(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isLocalAppUrl(url)) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 880,
        height: 800,
        minWidth: 640,
        minHeight: 480,
        backgroundColor: "#100c16",
        autoHideMenuBar: true,
        icon: APP_ICON,
        title: "Gacha Tracker",
      },
    };
  });
  win.webContents.on("did-create-window", (child) => attachLinkHandler(child));
}

function createWindow(port) {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#100c16",
    title: "Gacha Tracker",
    icon: APP_ICON,
    autoHideMenuBar: true,
    show: false,
  });
  attachLinkHandler(win);
  win.once("ready-to-show", () => win.show());
  win.loadURL("http://127.0.0.1:" + port + "/");
}

app.whenReady().then(async () => {
  const port = await ensureServer();
  if (!port) {
    app.quit();
    return;
  }
  appPort = port;
  createWindow(appPort);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(appPort);
  });
});

app.on("window-all-closed", () => {
  app.quit();
});
