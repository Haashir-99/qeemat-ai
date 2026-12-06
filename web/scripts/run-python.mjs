// Runs a Python script with the project's virtual environment (../.venv), falling back to `python`.
// Usage: node scripts/run-python.mjs <script.py> [args...]
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  process.env.QEEMAT_PYTHON,
  resolve(web, "..", ".venv", "Scripts", "python.exe"),
  resolve(web, "..", ".venv", "bin", "python"),
].filter(Boolean);
const python = candidates.find((p) => existsSync(p)) ?? "python";
const [script, ...args] = process.argv.slice(2);
const r = spawnSync(python, [resolve(web, script), ...args], { stdio: "inherit", cwd: resolve(web, "..") });
process.exit(r.status ?? 1);
