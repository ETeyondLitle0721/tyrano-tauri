import fs from "node:fs";
import axios from "axios";

const game_id = process.argv[2];

const language_list = [
    "en", "zh-hans", "zh-hant", "ko", "ru", "de", "fr", "es", "pt-br", "ja"
];

const get_info = async (game_id, language) => {
    const html_text = (await axios.get("https://novelgame.jp/games/show/" +
        game_id + "?lang=" + language.toUpperCase())).data;

    console.log(language, "ready");

    const keywords = html_text.match(/<meta name='keywords' content='([^']*)' \/>/);
    const desc = html_text.match(/<meta name="description" content="([^"]*)">/);
    const cover = html_text.match(/<meta property="og:image" content="([^"]*)">/);
    const detail = html_text.match(/<div class="gameDetailInfo"> ([\s\S]*?)<p/);

    return {
        "title": keywords[1].split(",")[0],
        "desc": desc[1],
        "detail": detail[1].trim().replaceAll("\r\n", "").replace(/<br \/>/g, "\n"),
        "cover": cover[1]
    };
}

// 趁他不注意直接全部获取
const data = await Promise.allSettled(language_list.map((language) =>
    get_info(game_id, language).then((data) => Object.assign(data, { language }))));

const desc_list = [], cover_list = [];

console.log(Object.assign(Object.fromEntries(Object.entries(Object.groupBy(data.map(
    ({ value }) => value), ({ language }) => language
)).map(([ language, [ { language: _, desc, cover, ...data } ] ]) => [
    language, data, desc_list.push(desc), cover_list.push(cover)
])), { "id": +game_id, "desc": desc_list[0], "cover": cover_list[0] }));