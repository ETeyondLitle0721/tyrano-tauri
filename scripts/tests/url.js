import fs from "fs";
import axios from "axios";
import logger from "../depends/logger.js"

const game_id = process.argv[2];

const html_text = (await axios.get("https://novelgame.jp/games/download/win/" + game_id, {
    "headers": { "Referer": "https://novelgame.jp/" }
})).data;

logger.tlog("url", game_id, "ready");

fs.writeFileSync("./test.html", html_text);

const keywords = html_text.match(/「([^']*)」のwin版のダウンロードを行います/);
const url = html_text.match(/<a href="([^"]*)" class="primaryBtn">ダウンロードする<\/a>/);

console.log({
    "id": +game_id,
    "title": keywords[1],
    "url": url[1],
    "icon": "https://novelgame.jp/files/icon/" + game_id + "_pwa_icon.png"
});