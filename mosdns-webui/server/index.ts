import "dotenv/config";
import { existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import express from "express";
import dnsRouter from "./routes/dns";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");
const distDir = join(rootDir, "dist");
const isProduction = process.env.NODE_ENV === "production";
const host = process.env.HOST || "0.0.0.0";
const port = Number(process.env.NGINX_PORT ? (process.env.DEFAULT_APP_PORT || 3000) : (process.env.PORT || 3000));
const vitePackage = "vite";

function requireBasicAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const username = process.env.WEBUI_USERNAME;
  const password = process.env.WEBUI_PASSWORD;

  if (!username || !password) {
    next();
    return;
  }

  const authorization = req.headers.authorization || "";
  const [scheme, encoded] = authorization.split(" ");
  const expected = Buffer.from(`${username}:${password}`).toString("base64");

  if (scheme === "Basic" && encoded === expected) {
    next();
    return;
  }

  res.setHeader("WWW-Authenticate", 'Basic realm="mosdns WebUI"');
  res.status(401).json({
    success: false,
    error: { code: "UNAUTHORIZED", message: "需要登录" },
  });
}

async function main(): Promise<void> {
  const app = express();

  app.disable("x-powered-by");
  app.use(requireBasicAuth);
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/dns", dnsRouter);

  if (isProduction) {
    if (!existsSync(distDir)) {
      throw new Error("dist 目录不存在，请先执行 npm run build");
    }
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(join(distDir, "index.html"));
    });
  } else {
    const { createServer } = await import(vitePackage);
    const vite = await createServer({
      root: rootDir,
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(port, host, () => {
    console.log(`mosdns WebUI listening on http://${host}:${port}`);
  });
}

main().catch((error) => {
  console.error("mosdns WebUI failed to start:", error);
  process.exit(1);
});
