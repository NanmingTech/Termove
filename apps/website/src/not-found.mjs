export function notFound(domestic) {
  const base = domestic ? '/domestic/' : '/';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>404 · Termove</title><link rel="stylesheet" href="${base}styles.css"><link rel="icon" href="${base}favicon.svg"></head>
<body><main class="container feedback-result"><h1><span class="prompt">&gt;</span> 404</h1>
<p>Page not found · <span lang="zh-CN">页面不存在</span></p>
<a href="${base}">English home</a> · <a lang="zh-CN" href="${base}zh">返回中文首页</a></main></body></html>\n`;
}
