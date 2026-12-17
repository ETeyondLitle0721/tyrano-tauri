import * as asar from "@electron/asar";
import yauzl from "yauzl";
import axios from "axios";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import logger from "./depends/logger.js";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");
const TAURI_CONF = path.join(ROOT, "src-tauri", "tauri.conf.json");
const METADATA_PATH = path.join(ROOT, "game-metadata.json");

const STAGES = new Set(["all", "metadata", "prepare", "build"]);
let stage = "all", game_id, electron_file;
if (STAGES.has(process.argv[2])) {
    stage = process.argv[2];
    game_id = process.argv[3];
    electron_file = process.argv[4];
} else {
    game_id = process.argv[2];
    electron_file = process.argv[3];
}

if (stage !== "build" && (!game_id || !/^\d+$/.test(game_id))) {
    logger.terror("用法: node scripts/build.js [all|metadata|prepare|build] <game_id> [electron_file]");
    process.exit(1);
}

const language_list = [
    "en", "zh-hans", "zh-hant", "ko", "ru", "de", "fr", "es", "pt-br", "ja"
];

async function get_electron_url_by_game_id(game_id) {
    const html_text = (await axios.get("https://novelgame.jp/games/download/win/" + game_id, {
        "headers": { "Referer": "https://novelgame.jp/" }
    })).data;

    logger.tlog("url", game_id, "ready");

    const keywords = html_text.match(/「([^']*)」のwin版のダウンロードを行います/);
    const url = html_text.match(/<a href="([^"]*)" class="primaryBtn">ダウンロードする<\/a>/);

    return {
        "id": +game_id,
        "title": keywords[1],
        "url": url[1],
        "icon": "https://novelgame.jp/files/icon/" + game_id + "_pwa_icon.png"
    };
}

async function get_game_info_by_game_id(game_id) {
    const extras = {};

    const get_info = async (game_id, language) => {
        const html_text = (await axios.get("https://novelgame.jp/games/show/" +
            game_id + "?lang=" + language.toUpperCase())).data;

        logger.tlog("game_info", language, "ready");

        const keywords = html_text.match(/<meta name='keywords' content='([^']*)' \/>/);
        const desc = html_text.match(/<meta name="description" content="([^"]*)">/);
        const cover = html_text.match(/<meta property="og:image" content="([^"]*)">/);
        const detail = html_text.match(/<div class="gameDetailInfo"> ([\s\S]*?)<p/);
        const avatar = html_text.match(/<img class="user_img" src="([^"]*)" alt="([^"]*)">/);

        extras.desc ??= desc[1];
        extras.cover ??= cover[1];
        extras.avatar ??= "https://novelgame.jp" + avatar[1];
        extras.author ??= avatar[2];
        extras.author_id ??= +avatar[1].match(/\d+/)[0];

        return {
            "title": keywords[1].split(",")[0],
            "detail": detail[1].trim().replaceAll("\r\n", "").replace(/<br \/>/g, "\n")
        };
    };

    const data = await Promise.allSettled(language_list.map((language) =>
        get_info(game_id, language).then((data) => Object.assign(data, { language }))));

    const fulfilled = data.filter((item) => item.status === "fulfilled").map((item) => item.value);
    if (fulfilled.length === 0) {
        throw new Error("无法获取游戏信息");
    }
    data.filter((item) => item.status === "rejected").forEach((item) => {
        logger.twarn("game_info failed:", item.reason);
    });

    return Object.assign(Object.fromEntries(Object.entries(Object.groupBy(fulfilled,
        ({ language }) => language)).map(([language, [{ "language": _, ...info }]]) => [
        language, info
    ])), { "id": +game_id, ...extras });
}

function format_bytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "--";
    const units = ["B", "KB", "MB", "GB"];
    let value = bytes, index = 0;
    while (value >= 1024 && index < units.length - 1) {
        value /= 1024;
        index++;
    }
    return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function format_eta(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
    const minute = Math.floor(seconds / 60);
    const second = Math.floor(seconds % 60);
    return `${minute}:${second.toString().padStart(2, "0")}`;
}

function render_progress(received, total, speed) {
    const width = 28;
    const ratio = total > 0 ? Math.min(received / total, 1) : 0;
    const filled = Math.round(width * ratio);
    const bar = "█".repeat(filled) + "·".repeat(width - filled);
    const percent = (ratio * 100).toFixed(1);
    const detail = total > 0
        ? `${format_bytes(received)} / ${format_bytes(total)}  ${format_bytes(speed)}/s  剩余 ${format_eta((total - received) / speed)}`
        : `${format_bytes(received)}  ${format_bytes(speed)}/s`;
    process.stdout.write(`\r  下载中 [${bar}] ${percent}%  ${detail}   `);
}

function download_file(url, dest, headers = {}, on_progress = null) {
    return new Promise((resolve, reject) => {
        axios.get(url, { "responseType": "stream", headers }).then((response) => {
            const out = fs.createWriteStream(dest);
            const total = Number(response.headers["content-length"]) || 0;
            let received = 0;
            let last_render = 0;

            response.data.on("data", (chunk) => {
                received += chunk.length;
                if (!on_progress) return;
                const now = Date.now();
                if (now - last_render < 100 && received < total) return;
                last_render = now;
                const elapsed = (now - (response.data.startTime ?? now)) / 1000;
                const speed = elapsed > 0 ? received / elapsed : 0;
                on_progress(received, total, speed);
            });

            response.data.pipe(out);
            out.on("finish", () => {
                if (on_progress) {
                    const elapsed = (Date.now() - (response.data.startTime ?? Date.now())) / 1000;
                    on_progress(received, total, elapsed > 0 ? received / elapsed : 0);
                    process.stdout.write("\n");
                }
                resolve();
            });
            out.on("error", reject);
            response.data.on("error", reject);
            response.data.startTime = Date.now();
        }).catch(reject);
    });
}

function unzip(zip_path, dest_dir) {
    return new Promise((resolve, reject) => {
        yauzl.open(zip_path, { "lazyEntries": true }, (err, zipfile) => {
            if (err) return reject(err);
            const root = path.resolve(dest_dir);
            zipfile.readEntry();
            zipfile.on("entry", (entry) => {
                const target = path.resolve(root, entry.fileName);
                if (!target.startsWith(root + path.sep)) {
                    zipfile.readEntry();
                    return;
                }
                if (/\/$/.test(entry.fileName)) {
                    fs.mkdirSync(target, { "recursive": true });
                    zipfile.readEntry();
                    return;
                }
                fs.mkdirSync(path.dirname(target), { "recursive": true });
                zipfile.openReadStream(entry, (stream_err, stream) => {
                    if (stream_err) return reject(stream_err);
                    const out = fs.createWriteStream(target);
                    stream.pipe(out);
                    out.on("finish", () => zipfile.readEntry());
                    out.on("error", reject);
                    stream.on("error", reject);
                });
            });
            zipfile.on("end", resolve);
            zipfile.on("error", reject);
        });
    });
}

function find_file(dir, name) {
    for (const entry of fs.readdirSync(dir, { "withFileTypes": true })) {
        const current = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            const found = find_file(current, name);
            if (found) return found;
        } else if (entry.name === name) {
            return current;
        }
    }
    return null;
}

function run_command(command, args) {
    return new Promise((resolve, reject) => {
        const quoted = args.map((arg) => /\s/.test(arg) ? `"${arg}"` : arg);
        const child = spawn(command, quoted, { "shell": true, "stdio": "inherit" });
        child.on("error", reject);
        child.on("exit", (code) => {
            if (code === 0) resolve();
            else reject(new Error(`${command} ${args.join(" ")} 退出码 ${code}`));
        });
    });
}

async function stage_metadata(game_id) {
    logger.tlog("stage", "metadata", game_id);
    const game_info = await get_game_info_by_game_id(game_id);
    const download_info = await get_electron_url_by_game_id(game_id);
    fs.writeFileSync(METADATA_PATH, JSON.stringify({ game_info, download_info }, null, 2));
    logger.tlog("metadata", "saved to", METADATA_PATH);
    logger.tinfo("游戏标题:", download_info.title);
    return { game_info, download_info };
}

async function stage_prepare(game_id, electron_file, metadata) {
    logger.tlog("stage", "prepare", game_id);

    const temp_dir = fs.mkdtempSync(path.join(os.tmpdir(), `tyrano-build-${game_id}-`));
    try {
        const { game_info, download_info } = metadata;
        let zip_path;
        if (electron_file) {
            zip_path = path.resolve(electron_file);
            if (!fs.existsSync(zip_path)) {
                throw new Error(`Electron 分发文件不存在: ${zip_path}`);
            }
            logger.tlog("download", "使用本地文件", zip_path);
        } else {
            zip_path = path.join(temp_dir, "game.zip");
            logger.tlog("download", download_info.url);
            await download_file(
                download_info.url,
                zip_path,
                { "Referer": "https://novelgame.jp/" },
                render_progress
            );
        }
        logger.tlog("download", "ready");

        const extract_dir = path.join(temp_dir, "extracted");
        fs.mkdirSync(extract_dir, { "recursive": true });
        await unzip(zip_path, extract_dir);
        logger.tlog("unzip", "ready");

        const asar_path = find_file(extract_dir, "app.asar");
        if (!asar_path) throw new Error("未找到 app.asar");

        const old_node_modules = path.join(SRC_DIR, "node_modules");
        if (fs.existsSync(old_node_modules)) {
            fs.rmSync(old_node_modules, { "recursive": true, "force": true });
        }

        const file_list = [
            "index.html",
            "game.html",
            "main.js",
            "package.json",
            "preload.js",
            "tyrano.icns",
            "tyrano.ico"
        ];

        let count = 0;
        for (const packed of asar.listPackage(asar_path)) {
            const in_archive = packed.replace(/^[\\/]/, "");
            const relative = in_archive.replace(/\\/g, "/");
            if (file_list.includes(relative)) continue;
            if (relative.startsWith("node_modules/")) continue;

            const info = asar.statFile(asar_path, in_archive);
            if ("files" in info || "link" in info) continue;

            const target = path.join(SRC_DIR, ...relative.split("/"));
            fs.mkdirSync(path.dirname(target), { "recursive": true });
            fs.writeFileSync(target, asar.extractFile(asar_path, in_archive));
            count++;
        }
        logger.tlog("asar", `${count} files extracted`);

        const cover_path = path.join(SRC_DIR, "cover.png");
        await download_file(download_info.icon, cover_path);
        logger.tlog("cover", "ready");

        const config_path = path.join(SRC_DIR, "data", "system", "Config.tjs");
        let config = fs.readFileSync(config_path, "utf8");
        if (config.includes(";configSave=file")) {
            config = config.replace(";configSave=file", ";configSave=webstorage");
            fs.writeFileSync(config_path, config);
            logger.tlog("Config.tjs", "configSave -> webstorage");
        } else {
            logger.twarn("Config.tjs 未找到 ;configSave=file，跳过修改");
        }

        const game_data = {
            "cover": "./cover.png",
            "author": game_info.author,
            "titles": {},
            "intros": {}
        };
        for (const lang of language_list) {
            game_data.titles[lang] = game_info[lang]?.title ?? "";
            game_data.intros[lang] = game_info[lang]?.detail ?? "";
        }

        const index_path = path.join(SRC_DIR, "index.html");
        let html = fs.readFileSync(index_path, "utf8");
        html = html.replace(/const GAME = \{[\s\S]*?\n\};/, "const GAME = {};");
        if (!html.includes("const GAME = {};")) {
            throw new Error("index.html 中未找到 const GAME = {}; 占位符");
        }
        const serialized = JSON.stringify(game_data, null, 4).replace(/</g, "\\u003c");
        html = html.replace("const GAME = {};", () => `const GAME = ${serialized};`);
        fs.writeFileSync(index_path, html);
        logger.tlog("index.html", "GAME data injected");

        const conf = JSON.parse(fs.readFileSync(TAURI_CONF, "utf8"));
        const product_name = game_info.ja?.title || game_info.en?.title || download_info.title;
        conf.productName = product_name;
        conf.app.windows[0].title = product_name;
        conf.identifier = conf.identifier.replace(/\.[^.]+$/, ".g" + game_id);
        fs.writeFileSync(TAURI_CONF, JSON.stringify(conf, null, 2) + "\n");
        logger.tlog("tauri.conf.json", product_name, conf.identifier);

        await run_command("npx", ["tauri", "icon", "--fit", "cover", cover_path]);
        logger.tlog("icon", "ready");
        logger.tlog("prepare", "done");
    } finally {
        fs.rmSync(temp_dir, { "recursive": true, "force": true });
    }
}

async function stage_build() {
    logger.tlog("stage", "build");
    const args = ["tauri", "build"];
    if (process.platform === "win32") args.push("--no-bundle");
    await run_command("npx", args);
    logger.tlog("build", "done");
}

async function main() {
    if (stage === "metadata") {
        await stage_metadata(game_id);
    } else if (stage === "prepare") {
        const metadata = JSON.parse(fs.readFileSync(METADATA_PATH, "utf8"));
        await stage_prepare(game_id, electron_file, metadata);
    } else if (stage === "build") {
        await stage_build();
    } else {
        const metadata = await stage_metadata(game_id);
        await stage_prepare(game_id, electron_file, metadata);
        await stage_build();
    }
}

main().catch((error) => {
    logger.terror(error);
    process.exit(1);
});
