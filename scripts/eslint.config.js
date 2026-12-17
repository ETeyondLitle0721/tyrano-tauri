import globals from "globals"; // 我已安装

export default [
    {
        "files": [ "**/*.js", "**/*.mjs", "**/*.cjs" ],

        "languageOptions": {
            "ecmaVersion": "latest",
            "sourceType": "module",
            "globals": {
                ...globals.node,    // 支持 process, require, __dirname 等 Node 全局变量
                ...globals.builtin, // 支持 Array, Math, Promise 等原生对象
            },
        },

        "rules": {
            "no-undef": "error",

            "no-use-before-define": [ "error", {
                "functions": false, "classes": true, "variables": true
            } ],

            // ✅ 改动 1：把原本错挂在 no-const-assign 上的配置传给 no-unused-vars
            "no-unused-vars": [ "error", {
                "vars": "all", "args": "after-used",
                "varsIgnorePattern": "^_",
                "argsIgnorePattern": "^_",
                "caughtErrorsIgnorePattern": "^_"
            } ],

            // ✅ 改动 2：no-const-assign 只保留错误级别，不传对象参数
            "no-const-assign": "error",

            "no-caller": "error",

            "quotes": [ "warn", "double", {
                "avoidEscape": true, "allowTemplateLiterals": true
            } ],

            "quote-props": [ "warn", "always", {
                "numbers": false, "keywords": true
            } ],

            "prefer-const": "error",
        },
    }
];