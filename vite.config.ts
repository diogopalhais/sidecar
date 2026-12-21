import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execFile } from "node:child_process";
import type { IncomingMessage } from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { pickEditor } from "./core/editor.ts";
import { githubAccounts } from "./core/repo.ts";
import { newSession, recentFolders } from "./core/launch.ts";
import { loadSettings, saveSettings } from "./core/settings.ts";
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

// Runs the watcher inside the dev server and streams snapshots to the window
// with server-sent events. The Tauri app will host the same core later.
function sidecar(): Plugin {
  return {
    name: "sidecar-api",
    configureServer(server) {
      const watcher = new Watcher();
      void loadSettings().then((settings) => watcher.setSound(settings.sound));
      // A short system sound when a session starts waiting on you.
      watcher.onAlert = () => {
        if (watcher.sound) execFile("afplay", ["-v", "0.6", "/System/Library/Sounds/Tink.aiff"], { timeout: 3000 }, () => {});
      };
      watcher.start();
      server.httpServer?.once("close", () => watcher.stop());

      // The door for http://sidecar.localhost: scripts/install-domain.sh forwards port 80
      // here. The forward needs a port of its own, because pf drops direct connections
      // to the port it forwards to, and the Toolbelt, hooks and status line use 4317.
      // One door for the whole process: when this file changes, Vite restarts the server
      // in place, and the new server runs this before the old one closes. A second door
      // would find 4318 still taken and fail, and then the old one would close, leaving
      // none. The door only passes bytes to 4317, so the same one serves every restart.
      const process_ = globalThis as { sidecarDoor?: net.Server };
      if (!process_.sidecarDoor) {
        const door = net.createServer((client) => {
          const upstream = net.connect(4317, "127.0.0.1");
          client.pipe(upstream).pipe(client);
          client.on("error", () => upstream.destroy());
          upstream.on("error", () => client.destroy());
        });
        door.on("error", (error: NodeJS.ErrnoException) => {
          console.warn(`sidecar.localhost is off: port 4318 is not free (${error.code}).`);
          process_.sidecarDoor = undefined; // try again at the next restart
        });
        door.listen(4318, "127.0.0.1");
        process_.sidecarDoor = door;
      }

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

      // From bin/sidecar-hook and bin/sidecar-statusline. Answer at once; the
      // scripts never wait for Sidecar.
      for (const [path, take] of [
        ["/api/hook", (body: unknown) => watcher.hook(body)],
        ["/api/statusline", (body: unknown) => watcher.statusLine(body)],
      ] as const) {
        server.middlewares.use(path, (req, res) => {
          if (!allowed(req)) {
            res.statusCode = 403;
            return res.end();
          }
          readJson(req).then(take, () => {});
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
            return res.end("Only web links open from Sidecar.");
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
            if (body?.action === "close") return watcher.close(key);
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
  plugins: [react(), tailwindcss(), sidecar()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // A fixed port: the Toolbelt, the hooks and the status line all look for 4317, so a busy port must fail, not move.
  server: { port: 4317, strictPort: true, host: "127.0.0.1" },
});
