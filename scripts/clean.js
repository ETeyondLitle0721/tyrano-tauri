import fs from "node:fs";
import path from "node:path";
import logger from "./depends/logger.js";

const SRC_DIR = path.join(process.cwd(), "src");
const KEEP = new Set(["index.html", "game.html"]);

if (!fs.existsSync(SRC_DIR)) {
    logger.tlog("clean", "src 目录不存在，无需清理");
    process.exit(0);
}

let removed = 0;
for (const entry of fs.readdirSync(SRC_DIR)) {
    if (KEEP.has(entry)) continue;
    fs.rmSync(path.join(SRC_DIR, entry), { "recursive": true, "force": true });
    removed++;
}
logger.tlog("clean", `已删除 ${removed} 项`);

const index_path = path.join(SRC_DIR, "index.html");
if (fs.existsSync(index_path)) {
    const html = fs.readFileSync(index_path, "utf8");
    const restored = html.replace(/const GAME = \{[\s\S]*?\n\};/, "const GAME = {};");
    if (restored !== html) {
        fs.writeFileSync(index_path, restored);
        logger.tlog("clean", "index.html 的 GAME 占位符已恢复");
    }
}
const cover_path = path.join("src-tauri/icons");
if (fs.existsSync(cover_path)) {
    fs.rmSync(cover_path, { "recursive": true, "force": true });
    logger.tlog("clean", "已删除 src-tauri/icons 目录");
}

logger.tlog("clean", "完成");
