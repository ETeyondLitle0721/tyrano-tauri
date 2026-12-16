import fs from "node:fs";
import axios from "axios";

const game_id = process.argv[2];

const html_text = (await axios.get("https://novelgame.jp/games/download/win/" + game_id)).data;

const keywords = html_text.match(/「([^']*)」のwin版のダウンロードを行います/);
const url = html_text.match(/<a href="([^"]*)" class="primaryBtn">ダウンロードする<\/a>/);

console.log({
    "id": +game_id,
    "title": keywords[1],
    "url": url[1]
});