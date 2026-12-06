#!/usr/bin/env node
// Builds the print edition and its Markdown twins from the data in index.html, so they never drift apart:
//   book.html      every section, choice and volume of the gamebook as plain HTML, readable without JavaScript
//   book.html.md   the same in Markdown
//   index.md       the game page in Markdown (what it is, the rules, the volumes)
//   llms.txt       the map for LLMs, per https://llmstxt.org/ (allowed under a subpath, covers the pages below it)
//
//   node scripts/print-edition.js           writes all four
//   node scripts/print-edition.js --check   fails if any of them is out of date (the tests run this)
//
// No dependencies, only Node.
"use strict";
const fs = require("fs");
const path = require("path");

// The address the game is published at. Change it (and the canonical, og and JSON-LD addresses in index.html, and sitemap.xml)
// when the game moves to limateor.com/game/.
const SITE = "https://liori9.github.io/limateor-gamebook/";
const BLOG = "https://www.limateor.com/";
const LIOR = "https://www.limateor.com/#lior";

const ROOT = path.join(__dirname, "..");

/** Reads the top-level data consts from index.html. They end where the engine's IIFE begins, right after SECTIONS. */
function readData(html) {
  const start = html.indexOf("const THREADS = [");
  const sec = html.indexOf("const SECTIONS = {");
  const end = html.indexOf("\n};\n", sec);
  if (start < 0 || sec < 0 || end < 0) throw new Error("could not find the data block in index.html");
  const block = html.slice(start, end + 3);
  // eslint-disable-next-line no-new-func
  return new Function(`${block}\nreturn { THREADS, POSTS, SECTIONS, STATS, KEYS, STAMPS };`)();
}

/** The rules as they appear on the page (the list in #rules), with only <b> kept. */
function readRules(html) {
  const m = html.match(/<ol class="rules">([\s\S]*?)<\/ol>/);
  if (!m) throw new Error("could not find the rules in index.html");
  return [...m[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => x[1].replace(/<(?!\/?b>)[^>]+>/g, "").trim());
}

/** The @font-face rules the print edition uses, copied from index.html so the paths stay the same. */
function readFonts(html) {
  return html.split("\n").filter((l) => /^@font-face\{font-family:'(Heebo|Frank Ruhl Libre)';font-style:normal;font-weight:(400|700);/.test(l)).join("\n");
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const postUrl = (slug) => `${BLOG}${slug}/`;
const signed = (v) => (v > 0 ? `+${v}` : `${v}`);

/** Everything the book says about one section, in plain text, so the HTML and the Markdown read the same. */
function sectionModel(n, S, D, bySlug) {
  const { STATS, KEYS, STAMPS } = D;
  const notes = [];
  if (S.voice && S.voice.d) notes.push(S.voice.d);
  const fx = [];
  if (S.key) fx.push(`מצאתם את ${KEYS[S.key]}.`);
  if (S.stamp) fx.push(`קיבלתם את ${STAMPS[S.stamp]}.`);
  if (S.gain) fx.push(`קיבלתם: ${S.gain}.`);
  if (S.fx) fx.push(`${Object.entries(S.fx).map(([k, v]) => `${STATS[k]} ${signed(v)}`).join(", ")}.`);
  if (S.restore) fx.push(`ה${STATS[S.restore]} חוזרת לפחות לערך ההתחלתי שלה.`);
  if (S.roll) fx.push("כאן מגלגלים את כרטיס ההרפתקה: קובייה אחת לכל תכונה, ועוד 6.");
  if (fx.length) notes.push(fx.join(" "));

  let vol = null;
  if (S.post) {
    const P = bySlug[S.post];
    if (!P) throw new Error(`section ${n} points at an unknown post: ${S.post}`);
    vol = { t: P.t, url: postUrl(P.s), one: P.one };
  }
  const test = S.test && { lead: `${S.test.l}: גלגלו שתי קוביות. אם הסכום לא עולה על ה${STATS[S.test.k]} שלכם,`, pass: S.test.pass, fail: S.test.fail };
  const choices = (S.c || []).map((c) => {
    let extra = "";
    if (c.need === "keysAll") extra += " (רק עם שלושת המפתחות)";
    if (c.need === "team3") extra += " (אחרי שלוש פינות בחדר הצוות)";
    if (c.needRoll) extra += " (אחרי שגלגלתם את הכרטיס)";
    if (c.gain) extra += ` (ותקבלו: ${c.gain})`;
    return { text: `אם תבחרו ${c.l}${extra},`, to: c.to };
  });
  // The interactive page draws the quotes as objects (a title block, a boarding pass). Here: their words.
  const quote = S.voice && S.voice.q ? { q: S.voice.q, who: S.voice.who } : null;
  return { n, t: S.t, x: S.x || [], quote, notes, vol, test, choices, end: !!S.end };
}

function model(html) {
  const D = readData(html);
  const bySlug = Object.fromEntries(D.POSTS.map((p) => [p.s, p]));
  const nums = Object.keys(D.SECTIONS).map(Number).sort((a, b) => a - b);
  return {
    rules: readRules(html),
    sections: nums.map((n) => sectionModel(n, D.SECTIONS[n], D, bySlug)),
    posts: [...D.POSTS].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)),
  };
}

const INTRO = "ספר־משחק על ארכיטקט תוכנה שמחפש פשטות ויזם טכנולוגי שלא מפסיק לחלום, על בסיס הבלוג limateor של ליאור ישראל.";

function buildHtml(html, M) {
  const go = (n) => `<a href="#s-${n}">עברו לסעיף ${n}</a>`;
  const { rules, posts } = M;
  const sections = M.sections.map((m) => {
    const out = [`<section id="s-${m.n}" aria-labelledby="h-${m.n}">`, `<h2 id="h-${m.n}"><span class="num">${m.n}</span> ${esc(m.t)}</h2>`];
    for (const p of m.x) out.push(`<p>${esc(p)}</p>`);
    if (m.quote) out.push(`<blockquote><p>"${esc(m.quote.q)}"</p><p class="who">${esc(m.quote.who)}</p></blockquote>`);
    for (const t of m.notes) out.push(`<p class="note">${esc(t)}</p>`);
    if (m.vol) out.push(`<p class="vol"><span class="lbl">הכרך של הסעיף:</span> <a href="${m.vol.url}" dir="auto">${esc(m.vol.t)}</a><br>${esc(m.vol.one)}</p>`);
    if (m.test) out.push(`<p class="test">${esc(m.test.lead)} ${go(m.test.pass)}. אחרת, ${go(m.test.fail)}.</p>`);
    if (m.choices.length) out.push(`<ul class="choices">\n${m.choices.map((c) => `<li>${esc(c.text)} ${go(c.to)}.</li>`).join("\n")}\n</ul>`);
    if (m.end) out.push(`<p class="end">סוף ההרפתקה. <a href="#s-1">להתחיל מחדש</a></p>`);
    out.push("</section>");
    return out.join("\n");
  });

  const volumes = posts.map((P) => [
    `<article id="v-${esc(P.s)}" aria-labelledby="vh-${esc(P.s)}">`,
    `<h3 id="vh-${esc(P.s)}"><a href="${postUrl(P.s)}" dir="auto">${esc(P.t)}</a></h3>`,
    `<p class="date">${esc(P.d)}</p>`,
    `<p class="one">${esc(P.one)}</p>`,
    `<p>${esc(P.para)}</p>`,
    "</article>",
  ].join("\n"));

  const title = "שבע עשרה שנה של מחשבות: המהדורה המודפסת";
  const description = "המהדורה המודפסת של ספר־המשחק על בסיס הבלוג limateor של ליאור ישראל: כל 61 הסעיפים והבחירות וכל 42 הכרכים, בדף אחד שנקרא בלי JavaScript.";
  const ld = {
    "@context": "https://schema.org",
    "@type": "Book",
    "@id": `${SITE}book.html#book`,
    name: "שבע עשרה שנה של מחשבות",
    alternateName: "Limateor Gamebook",
    description,
    url: `${SITE}book.html`,
    inLanguage: "he",
    genre: "ספר־משחק",
    bookFormat: "https://schema.org/EBook",
    isAccessibleForFree: true,
    author: { "@type": "Person", "@id": LIOR, name: "ליאור ישראל", alternateName: "Lior Israel", url: BLOG },
    isBasedOn: { "@type": "Blog", name: "limateor", url: BLOG, inLanguage: "he", author: { "@id": LIOR } },
    workExample: { "@type": "WebApplication", "@id": `${SITE}#game`, url: SITE },
    hasPart: posts.map((P) => ({ "@type": "BlogPosting", headline: P.t, url: postUrl(P.s), datePublished: P.d, description: P.one, inLanguage: "he", author: { "@id": LIOR } })),
  };

  return `<!DOCTYPE html>
<!-- Generated by scripts/print-edition.js from the data in index.html. Do not edit by hand. -->
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="light dark">
<link rel="canonical" href="${SITE}book.html">
<link rel="alternate" type="text/markdown" href="book.html.md">
<link rel="describedby" href="llms.txt">
<meta property="og:type" content="book">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}book.html">
<meta property="og:image" content="${SITE}og.jpg">
<meta property="og:locale" content="he_IL">
<meta property="og:site_name" content="Limateor Gamebook">
<meta name="twitter:card" content="summary_large_image">
<style>
${readFonts(html)}
:root{--bg:#FBF7EE;--ink:#1B2340;--soft:#4A5268;--line:#D9D0BC;--link:#1D4BB0;--acc:#8A5A00;--card:#FFFFFF}
@media (prefers-color-scheme:dark){:root{--bg:#0F1A3A;--ink:#EEF0F6;--soft:#C3CADB;--line:#2E3B66;--link:#9DB8F5;--acc:#F5C934;--card:#16224A}}
*{box-sizing:border-box}
html{scroll-padding-top:16px}
body{margin:0;background:var(--bg);color:var(--ink);font-family:'Heebo',system-ui,sans-serif;font-size:1.0625rem;line-height:1.75}
main,header,footer{max-width:44rem;margin:0 auto;padding:0 20px}
h1,h2,h3{font-family:'Frank Ruhl Libre',serif;font-weight:700;line-height:1.25}
h1{font-size:clamp(2rem,6vw,3rem);margin:48px 0 8px}
h2{font-size:1.5rem;margin:0 0 12px}
h3{font-size:1.15rem;margin:0 0 4px}
a{color:var(--link);text-underline-offset:3px}
a:focus-visible{outline:3px solid var(--acc);outline-offset:2px;border-radius:2px}
.skip{position:absolute;inset-inline-start:12px;top:-60px;background:var(--card);padding:8px 14px;z-index:2}
.skip:focus{top:12px}
.kicker{margin:0;color:var(--acc);font-weight:700}
.lead{font-size:1.15rem}
.rules{padding-inline-start:1.2em}
.toc{display:flex;flex-wrap:wrap;gap:8px 20px;padding:0;list-style:none}
section{border-top:1px solid var(--line);padding:28px 0}
.num{display:inline-block;min-width:2.2em;color:var(--acc)}
.note,.test{background:var(--card);border-inline-start:4px solid var(--acc);padding:8px 14px;border-radius:6px}
.vol .lbl,.date{color:var(--soft)}
.choices{padding-inline-start:1.2em}
.choices li{margin:6px 0}
.end{font-weight:700}
blockquote{margin:16px 0;padding:4px 18px;border-inline-start:4px solid var(--acc)}
blockquote p{margin:4px 0;font-family:'Frank Ruhl Libre',serif;font-weight:700;font-size:1.3rem}
blockquote .who{font-family:'Heebo',system-ui,sans-serif;font-weight:400;font-size:1rem;color:var(--soft)}
#volumes{border-top:2px solid var(--ink);margin-top:24px}
article{padding:16px 0;border-bottom:1px solid var(--line)}
article p{margin:4px 0}
.one{font-weight:700}
footer{padding-top:24px;padding-bottom:48px;color:var(--soft)}
@media print{body{background:#fff;color:#000}a{color:#000}section{break-inside:avoid-page}.skip{display:none}}
</style>
<script type="application/ld+json">
${JSON.stringify(ld, null, 1).replace(/</g, "\\u003c")}
</script>
</head>
<body>
<a class="skip" href="#s-1">דילוג לסעיף 1</a>
<header>
<p class="kicker">ליאור ישראל</p>
<h1>שבע עשרה שנה של מחשבות</h1>
<p class="lead">ספר־משחק על ארכיטקט תוכנה שמחפש פשטות ויזם טכנולוגי שלא מפסיק לחלום, על בסיס הבלוג <a href="${BLOG}">limateor</a>. זו המהדורה המודפסת: כל הסעיפים בדף אחד, לקריאה בלי JavaScript. את הקוביות מגלגלים בעצמכם, ואת הכרטיס שומרים בראש.</p>
<p><a href="./">לגרסה האינטראקטיבית</a>, עם כרטיס הרפתקה, קוביות ושמירה.</p>
<h2>איך משחקים</h2>
<ol class="rules">
${rules.map((r) => `<li>${r}</li>`).join("\n")}
</ol>
<nav aria-label="תוכן">
<ul class="toc">
<li><a href="#s-1">להתחיל בסעיף 1</a></li>
<li><a href="#volumes">כל 42 הכרכים</a></li>
</ul>
</nav>
</header>
<main>
${sections.join("\n")}
<section id="volumes" aria-labelledby="volumes-h">
<h2 id="volumes-h">כל 42 הכרכים</h2>
<p>מהחדש לישן. התקצירים כתובים במילים שלנו, והטקסט המלא נמצא בבלוג.</p>
${volumes.join("\n")}
</section>
</main>
<footer>
<p>נוצר מאותם נתונים של <a href="./">ספר־המשחק</a>. הפוסטים המלאים ב־<a href="${BLOG}">limateor.com</a>.</p>
</footer>
</body>
</html>
`;
}

/* ===== Markdown, for LLMs (https://llmstxt.org/): llms.txt, and a .md twin of each page ===== */

// Escapes the few characters that would turn plain text into Markdown syntax.
const md = (s) => String(s).replace(/([\\`*_[\]<>])/g, "\\$1");
const mdRules = (rules) => rules.map((r, i) => `${i + 1}. ${md(r.replace(/<\/?b>/g, "\u0001")).replace(/\u0001([^\u0001]*)\u0001/g, "**$1**")}`).join("\n");
const mdVolume = (P) => `- [${md(P.t)}](${postUrl(P.s)}): ${md(P.one)}`;

function buildBookMd(M) {
  const out = [
    "# שבע עשרה שנה של מחשבות: המהדורה המודפסת",
    "",
    `> ${md(INTRO)} כל 61 הסעיפים וכל 42 הכרכים, בקובץ אחד.`,
    "",
    `מאת ליאור ישראל. הגרסה האינטראקטיבית: ${SITE}. אותו תוכן כדף אינטרנט: ${SITE}book.html.`,
    "",
    "## איך משחקים",
    "",
    mdRules(M.rules),
  ];
  for (const m of M.sections) {
    out.push("", `## סעיף ${m.n}: ${md(m.t)}`, "");
    for (const p of m.x) out.push(md(p), "");
    if (m.quote) out.push(`> "${md(m.quote.q)}"`, `> ${md(m.quote.who)}`, "");
    for (const t of m.notes) out.push(`_${md(t)}_`, "");
    if (m.vol) out.push(`הכרך של הסעיף: [${md(m.vol.t)}](${m.vol.url}). ${md(m.vol.one)}`, "");
    if (m.test) out.push(`${md(m.test.lead)} עברו לסעיף ${m.test.pass}. אחרת, עברו לסעיף ${m.test.fail}.`, "");
    for (const c of m.choices) out.push(`- ${md(c.text)} עברו לסעיף ${c.to}.`);
    if (m.end) out.push("סוף ההרפתקה.");
    while (out[out.length - 1] === "") out.pop();
  }
  out.push("", "## כל 42 הכרכים", "", "מהחדש לישן. התקצירים כתובים במילים שלנו, והטקסט המלא נמצא בבלוג.");
  for (const P of M.posts) out.push("", `### [${md(P.t)}](${postUrl(P.s)})`, "", P.d, "", `**${md(P.one)}**`, "", md(P.para));
  return out.join("\n") + "\n";
}

function buildIndexMd(M) {
  return [
    "# שבע עשרה שנה של מחשבות",
    "",
    `> ${md(INTRO)}`,
    "",
    `זו גרסת ה־Markdown של ${SITE}, ספר־משחק אינטראקטיבי: 61 סעיפים, כרטיס הרפתקה עם שלוש תכונות (סקרנות, התמדה, אמון), בדיקות בשתי קוביות ושלושה מפתחות. כל סעיף מבוסס על פוסט אמיתי מהבלוג, והפוסט נפתח בשלוש שכבות קריאה: משפט, פסקה ועומק.`,
    "",
    `כל הסעיפים והבחירות, כטקסט: [המהדורה המודפסת](${SITE}book.html.md).`,
    "",
    "## איך משחקים",
    "",
    mdRules(M.rules),
    "",
    "## הכרכים",
    "",
    "42 פוסטים מהבלוג, מהחדש לישן.",
    "",
    ...M.posts.map(mdVolume),
  ].join("\n") + "\n";
}

function buildLlms(M) {
  return [
    "# שבע עשרה שנה של מחשבות (Limateor Gamebook)",
    "",
    `> ${md(INTRO)} 61 סעיפים ו־42 כרכים, מ־2009 ועד היום.`,
    "",
    "ליאור ישראל כותב בבלוג limateor (https://www.limateor.com/) מ־2009. ספר־המשחק הופך את 42 הפוסטים להרפתקה: כל סעיף מבוסס על פוסט, ולכל פוסט יש משפט, פסקה וקישור לטקסט המלא. התקצירים כתובים במילים שלנו, והציטוטים של ליאור לקוחים מתוך הפוסטים.",
    "",
    "## ספר־המשחק",
    "",
    `- [המהדורה המודפסת, Markdown](${SITE}book.html.md): הכללים, כל 61 הסעיפים עם הבחירות, וכל 42 הכרכים, בקובץ אחד`,
    `- [המהדורה המודפסת, HTML](${SITE}book.html): אותו תוכן כדף אינטרנט שנקרא בלי JavaScript`,
    `- [ספר־המשחק האינטראקטיבי](${SITE}index.md): מה יש במשחק, הכללים ורשימת הכרכים. המשחק עצמו: ${SITE}`,
    "",
    "## הכרכים",
    "",
    "הפוסטים שעליהם מבוסס הספר, מהחדש לישן.",
    "",
    ...M.posts.map(mdVolume),
  ].join("\n") + "\n";
}

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const M = model(html);
const outputs = {
  "book.html": buildHtml(html, M),
  "book.html.md": buildBookMd(M),
  "index.md": buildIndexMd(M),
  "llms.txt": buildLlms(M),
};
if (process.argv.includes("--check")) {
  const stale = Object.entries(outputs).filter(([f, body]) => {
    const file = path.join(ROOT, f);
    return !fs.existsSync(file) || fs.readFileSync(file, "utf8") !== body;
  }).map(([f]) => f);
  if (stale.length) {
    console.error(`Out of date: ${stale.join(", ")}. Run: node scripts/print-edition.js`);
    process.exit(1);
  }
  console.log(`Up to date: ${Object.keys(outputs).join(", ")}.`);
} else {
  for (const [f, body] of Object.entries(outputs)) {
    fs.writeFileSync(path.join(ROOT, f), body);
    console.log(`wrote ${f}`);
  }
}
