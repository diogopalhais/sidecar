import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { devState, switchDev } from "./core/dev-branch.ts";
import { connect } from "./core/connect.ts";
import { pickEditor } from "./core/editor.ts";
import { loadPorts } from "./core/ports.ts";
import { githubAccounts } from "./core/repo.ts";
import { newSession, recentFolders } from "./core/launch.ts";
import { loadSettings, saveSettings } from "./core/settings.ts";
import { standup } from "./core/standup.ts";
import { Watcher } from "./core/watcher.ts";

/** Reads a JSON body of at most 1 MB. */
function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

/** From ports.env. Main: the Ward in use every day, which the Toolbelt, hooks and status line use. Dev: a branch in progress, from scripts/dev.sh. */
const { main: MAIN_PORT, dev: DEV_PORT, door } = loadPorts();
/** This server's port: the main one, unless scripts/dev.sh starts this as the dev server. */
const PORT = Number(process.env.WARD_PORT) || MAIN_PORT;
const IS_MAIN = PORT === MAIN_PORT;
/** Where port 80 arrives, when scripts/install-domain.sh is installed. Only the main server opens it. */
const DOOR_PORT = IS_MAIN && existsSync("/etc/pf.anchors/dev.ward") ? door : 0;

const NO_DEV_SERVER = [
  "HTTP/1.1 503 Service Unavailable",
  "Content-Type: text/plain; charset=utf-8",
  "Connection: close",
  "",
  "No dev server is running for dev.ward.localhost.",
  "Start one from ~/projects/ward with: scripts/dev.sh <branch>",
  "",
].join("\r\n");

/**
 * Passes one connection on by the name it asks for: dev.ward.localhost to the dev
 * server, every other name to the main one. It reads the Host line of the first request
 * only: a browser never reuses a connection for another name.
 */
function route(client: net.Socket) {
  client.once("data", (first: Buffer) => {
    const host = /^host:[ \t]*([^\s:]+)/im.exec(first.toString("latin1"))?.[1]?.toLowerCase() ?? "";
    const dev = host.startsWith("dev.");
    const upstream = net.connect(dev ? DEV_PORT : MAIN_PORT, "127.0.0.1");
    let connected = false;
    upstream.once("connect", () => (connected = true));
    upstream.on("error", () => {
      client.unpipe(upstream);
      if (dev && !connected) client.end(NO_DEV_SERVER);
      else client.destroy();
    });
    client.on("error", () => upstream.destroy());
    upstream.write(first);
    client.pipe(upstream).pipe(client);
  });
}

/**
 * The door for http://ward.localhost and http://dev.ward.localhost. It needs a port
 * of its own, because pf drops direct connections to the port it forwards to, and the
 * Toolbelt, hooks and status line use the main port.
 *
 * One door for the whole process: when this file changes, Vite restarts the server in
 * place and runs this again before the old server closes, so a second door would find
 * the port taken. The door calls the route through globalThis, so each restart swaps in
 * the new route without a new door.
 */
function openDoor() {
  const shared = globalThis as { wardDoor?: net.Server; wardRoute?: (client: net.Socket) => void; wardRoutes?: boolean };
  shared.wardRoute = route;
  if (!DOOR_PORT || (shared.wardDoor && shared.wardRoutes)) return;
  // A door from before routing passes everything to one server: close it and open one that routes.
  shared.wardDoor?.close();
  const door = net.createServer((client) => shared.wardRoute?.(client));
  let tries = 0;
  door.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE" && ++tries < 10) return void setTimeout(() => door.listen(DOOR_PORT, "127.0.0.1"), 200);
    console.warn(`ward.localhost is off: port ${DOOR_PORT} is not free (${error.code}).`);
    shared.wardDoor = undefined; // try again at the next restart
  });
  door.listen(DOOR_PORT, "127.0.0.1");
  shared.wardDoor = door;
  shared.wardRoutes = true;
}

/** The branch this server runs, for the "dev" marker in the header. */
function currentBranch(root: string): Promise<string> {
  return new Promise((resolve) =>
    execFile("git", ["branch", "--show-current"], { cwd: root, timeout: 3000 }, (error, out) => resolve(error ? "" : out.trim())),
  );
}

// Runs the watcher inside the dev server and streams snapshots to the window
// with server-sent events. The Tauri app will host the same core later.
function ward(): Plugin {
  return {
    name: "ward-api",
    configureServer(server) {
      const watcher = new Watcher();
      void loadSettings().then((settings) => watcher.setSound(settings.sound));
      // A short system sound when a session starts waiting on you. Only the main server
      // plays it, so a dev server running beside it does not play it twice.
      watcher.onAlert = () => {
        if (IS_MAIN && watcher.sound) execFile("afplay", ["-v", "0.6", "/System/Library/Sounds/Tink.aiff"], { timeout: 3000 }, () => {});
      };
      watcher.start();
      server.httpServer?.once("close", () => watcher.stop());

      openDoor();

      // Which server this page talks to: the dev one shows "dev" and its branch in the header.
      server.middlewares.use("/api/instance", (_req, res) => {
        void currentBranch(server.config.root).then((branch) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ app: "ward", dev: !IS_MAIN, branch, pid: process.pid }));
        });
      });

      server.middlewares.use("/api/stream", (req, res) => {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        const send = (snap: unknown) => res.write(`data: ${JSON.stringify(snap)}\n\n`);
        send(watcher.snapshot());
        const off = watcher.subscribe(send);
        const ping = setInterval(() => res.write(": ping\n\n"), 15000);
        req.on("close", () => {
          off();
          clearInterval(ping);
        });
      });

      // Only this page may call the actions: a POST from another site's page
      // carries that site's Origin.
      const allowed = (req: import("node:http").IncomingMessage) =>
        req.method === "POST" && (!req.headers.origin || req.headers.origin === `http://${req.headers.host}`);

      server.middlewares.use("/api/jump", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        const key = new URL(req.url ?? "", "http://x").searchParams.get("key") ?? "";
        watcher.jump(key).then(
          () => {
            res.statusCode = 204;
            res.end();
          },
          (error: Error) => {
            res.statusCode = 409;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.end(error.message);
          },
        );
      });

      // From bin/ward-hook and bin/ward-statusline. Answer at once; the
      // scripts never wait for Ward.
      for (const [path, take] of [
        ["/api/hook", (body: unknown) => watcher.hook(body)],
        ["/api/statusline", (body: unknown) => watcher.statusLine(body)],
      ] as const) {
        server.middlewares.use(path, (req, res) => {
          if (!allowed(req)) {
            res.statusCode = 403;
            return res.end();
          }
          readJson(req).then((body) => {
            take(body);
            // The scripts only send to the main server: pass a copy to a dev server, if one runs, so its
            // cards show prompts and cost too. Nothing waits on it.
            if (IS_MAIN) {
              fetch(`http://127.0.0.1:${DEV_PORT}${path}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(1000),
              }).catch(() => {});
            }
          }, () => {});
          res.statusCode = 204;
          res.end();
        });
      }

      server.middlewares.use("/api/sound", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        const on = new URL(req.url ?? "", "http://x").searchParams.get("on") === "1";
        watcher.setSound(on);
        void loadSettings().then((settings) => saveSettings({ ...settings, sound: on }));
        res.statusCode = 204;
        res.end();
      });

      // Setup files and skills, read when the window asks (they change rarely).
      server.middlewares.use("/api/setup", (req, res) => {
        if (req.method !== "GET") {
          res.statusCode = 405;
          return res.end();
        }
        watcher.setup().then(
          (data) => {
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(data));
          },
          (error: Error) => {
            res.statusCode = 500;
            res.end(error.message);
          },
        );
      });

      // The last two days, and the diff of one changed file: both read when the window asks.
      for (const [path, read] of [
        ["/api/standup", () => standup()],
        ["/api/diff", (q: URLSearchParams) => watcher.diff(q.get("key") ?? "", q.get("path") ?? "")],
      ] as const) {
        server.middlewares.use(path, (req, res) => {
          if (req.method !== "GET") {
            res.statusCode = 405;
            return res.end();
          }
          read(new URL(req.url ?? "", "http://x").searchParams).then(
            (data) => {
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify(data));
            },
            (error: Error) => {
              res.statusCode = 409;
              res.setHeader("Content-Type", "text/plain; charset=utf-8");
              res.end(error.message);
            },
          );
        });
      }

      // Opens a web link in your default browser. iTerm's Toolbelt drops links that open a new window.
      server.middlewares.use("/api/open-url", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        readJson(req).then((body) => {
          const url = String((body as { url?: unknown })?.url ?? "");
          if (!/^https?:\/\/[^\s]+$/.test(url)) {
            res.statusCode = 400;
            return res.end("Only web links open from Ward.");
          }
          execFile("open", [url], { timeout: 5000 }, (error) => {
            res.statusCode = error ? 500 : 204;
            res.end(error ? "Could not open the link." : undefined);
          });
        }, () => {
          res.statusCode = 400;
          res.end();
        });
      });

      // A new Claude Code session in a folder, in a new iTerm tab.
      server.middlewares.use("/api/new-session", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        readJson(req)
          .then((body) => newSession(String((body as { cwd?: unknown })?.cwd ?? "")))
          .then(
            () => {
              res.statusCode = 204;
              res.end();
            },
            (error: Error) => {
              res.statusCode = 409;
              res.end(error.message);
            },
          );
      });

      // The folders you used Claude Code in lately, for the header's "New session" list.
      server.middlewares.use("/api/recent-folders", (req, res) => {
        if (req.method !== "GET") {
          res.statusCode = 405;
          return res.end();
        }
        void recentFolders().then((folders) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(folders));
        });
      });

      // Your GitHub login and organisations, for the "Publish to GitHub" helper.
      server.middlewares.use("/api/github/accounts", (req, res) => {
        if (req.method !== "GET") {
          res.statusCode = 405;
          return res.end();
        }
        void githubAccounts().then((accounts) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(accounts));
        });
      });

      // The dev server's branch: GET lists what it can run, POST { branch } switches it.
      server.middlewares.use("/api/dev", (req, res) => {
        const busy = (root: string) =>
          watcher.snapshot().sessions.find((s) => s.state === "working" && (s.cwd === root || s.cwd.startsWith(`${root}/`) || s.work?.some((w) => w.root === root)))?.title;
        const fail = (error: Error) => {
          res.statusCode = 409;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(error.message);
        };
        if (req.method === "GET") {
          return void devState(DEV_PORT, busy).then((state) => {
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(state ?? null));
          }, fail);
        }
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        readJson(req)
          .then((body) => switchDev(String((body as { branch?: unknown })?.branch ?? ""), DEV_PORT, busy))
          .then(() => {
            res.statusCode = 202; // the switch restarts the server, so it runs after this answer
            res.end();
          }, fail);
      });

      // Adds Ward's hooks and status line to Claude Code's settings, from the notice's button.
      server.middlewares.use("/api/connect", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        connect().then(
          () => {
            res.statusCode = 204;
            res.end();
          },
          (error: Error) => {
            res.statusCode = 409;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.end(error.message);
          },
        );
      });

      // The editor that opens files from the Setup and Skills lists.
      server.middlewares.use("/api/editor", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        const id = new URL(req.url ?? "", "http://x").searchParams.get("id") ?? "";
        pickEditor(id).then(
          () => {
            res.statusCode = 204;
            res.end();
          },
          (error: Error) => {
            res.statusCode = 400;
            res.end(error.message);
          },
        );
      });

      server.middlewares.use("/api/open", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        const id = new URL(req.url ?? "", "http://x").searchParams.get("id") ?? "";
        watcher.open(id).then(
          () => {
            res.statusCode = 204;
            res.end();
          },
          (error: Error) => {
            res.statusCode = 409;
            res.end(error.message);
          },
        );
      });

      // The window asks for fresh PRs when it gains focus.
      server.middlewares.use("/api/prs/refresh", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        void watcher.github.refresh(true);
        void watcher.branchPrs.refresh(true);
        res.statusCode = 204;
        res.end();
      });

      // Actions on a session: pick a menu option, reply, stop the turn, compact, or close the session.
      server.middlewares.use("/api/act", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        const key = new URL(req.url ?? "", "http://x").searchParams.get("key") ?? "";
        readJson(req)
          .then((body: any) => {
            if (body?.action === "choose" && Number.isInteger(body.index) && typeof body.label === "string") {
              return watcher.choose(key, body.index, body.label);
            }
            if (body?.action === "reply" && typeof body.text === "string") return watcher.reply(key, body.text.slice(0, 20_000));
            if (body?.action === "stop") return watcher.interrupt(key);
            if (body?.action === "compact") return watcher.compact(key);
            if (body?.action === "startPlan" && typeof body.updatedAt === "number") return watcher.startPlan(key, body.updatedAt);
            if (body?.action === "hidePlan") return watcher.hidePlan(key);
            if (body?.action === "openPlan") return watcher.openPlan(key);
            if (body?.action === "close") return watcher.close(key);
            if (body?.action === "openFile" && typeof body.path === "string") return watcher.openChanged(key, body.path);
            if (body?.action === "run") return watcher.runLocal(key);
            throw new Error("Unknown action.");
          })
          .then(
            () => {
              res.statusCode = 204;
              res.end();
            },
            (error: unknown) => {
              res.statusCode = 409;
              res.setHeader("Content-Type", "text/plain; charset=utf-8");
              res.end(error instanceof Error ? error.message : String(error));
            },
          );
      });

      // Stops services from the Services list: for each, the process tree that listens on the port. Body: { ids: [...] }.
      server.middlewares.use("/api/service/stop", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        readJson(req)
          .then((body) => {
            const ids = (body as { ids?: unknown })?.ids;
            if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every((id) => typeof id === "string")) {
              throw new Error("Name the services to stop.");
            }
            return watcher.stopServices(ids);
          })
          .then(
            () => {
              res.statusCode = 204;
              res.end();
            },
            (error: unknown) => {
              res.statusCode = 409;
              res.setHeader("Content-Type", "text/plain; charset=utf-8");
              res.end(error instanceof Error ? error.message : String(error));
            },
          );
      });

      server.middlewares.use("/api/dismiss", (req, res) => {
        if (!allowed(req)) {
          res.statusCode = 403;
          return res.end();
        }
        const key = new URL(req.url ?? "", "http://x").searchParams.get("key");
        if (key) watcher.dismiss(key);
        res.statusCode = 204;
        res.end();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), ward()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // A fixed port: the Toolbelt, the hooks and the status line all look for the one in ports.env, so a busy
  // port must fail, not move. scripts/dev.sh runs a second server on the dev port (WARD_PORT).
  server: { port: PORT, strictPort: true, host: "127.0.0.1" },
});
