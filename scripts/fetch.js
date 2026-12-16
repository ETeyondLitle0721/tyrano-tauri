import fs from "node:fs";
import axios from "axios";

const game_id = process.argv[2];

const language_list = [
    "en", "zh-hans", "zh-hant", "ko", "ru", "de", "fr", "es", "pt-br", "ja"
], extras = {};

const get_info = async (game_id, language) => {
    const html_text = (await axios.get("https://novelgame.jp/games/show/" +
        game_id + "?lang=" + language.toUpperCase())).data;

    // fs.writeFileSync("./test.html", html_text);

    console.log(language, "ready");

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
}

// 趁他不注意直接全部获取
const data = await Promise.allSettled(language_list.map((language) =>
    get_info(game_id, language).then((data) => Object.assign(data, { language }))));

const desc_list = [], cover_list = [];

console.log(Object.assign(Object.fromEntries(Object.entries(Object.groupBy(data.map(
    ({ value }) => value), ({ language }) => language
)).map(([ language, [ { language: _, ...data } ] ]) => [
    language, data
])), { "id": +game_id, ...extras }));