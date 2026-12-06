#!/usr/bin/env node
// Builds book.html, the print edition: every section, choice and volume of the gamebook as plain HTML,
// readable without JavaScript. It reads the data straight from index.html, so the two never drift apart.
//
//   node scripts/print-edition.js           writes book.html
//   node scripts/print-edition.js --check   fails if book.html is out of date (the tests run this)
//
// No dependencies, only Node.
"use strict";
const fs = require("fs");
const path = require("path");

// The address the game is published at. Change it (and the canonical in index.html, and sitemap.xml)
// when the game moves to limateor.com/game/.
const SITE = "https://liori9.github.io/limateor-gamebook/";
const BLOG = "https://www.limateor.com/";
const LIOR = "https://www.limateor.com/#lior";

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "book.html");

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

function build(html) {
  const { POSTS, SECTIONS, STATS, KEYS, STAMPS } = readData(html);
  const bySlug = Object.fromEntries(POSTS.map((p) => [p.s, p]));
  const rules = readRules(html);
  const nums = Object.keys(SECTIONS).map(Number).sort((a, b) => a - b);
  const go = (n) => `<a href="#s-${n}">עברו לסעיף ${n}</a>`;

  const sections = nums.map((n) => {
    const S = SECTIONS[n];
    const out = [`<section id="s-${n}" aria-labelledby="h-${n}">`, `<h2 id="h-${n}"><span class="num">${n}</span> ${esc(S.t)}</h2>`];
    for (const p of S.x || []) out.push(`<p>${esc(p)}</p>`);
    // The interactive page draws these as objects (a title block, a boarding pass, a reader's card). Here: their words.
    if (S.voice && S.voice.q) out.push(`<blockquote><p>"${esc(S.voice.q)}"</p><p class="who">${esc(S.voice.who)}</p></blockquote>`);
    if (S.voice && S.voice.d) out.push(`<p class="note">${esc(S.voice.d)}</p>`);

    const notes = [];
    if (S.key) notes.push(`מצאתם את ${esc(KEYS[S.key])}.`);
    if (S.stamp) notes.push(`קיבלתם את ${esc(STAMPS[S.stamp])}.`);
    if (S.gain) notes.push(`קיבלתם: ${esc(S.gain)}.`);
    if (S.fx) notes.push(`${Object.entries(S.fx).map(([k, v]) => `${STATS[k]} ${signed(v)}`).join(", ")}.`);
    if (S.restore) notes.push(`ה${STATS[S.restore]} חוזרת לפחות לערך ההתחלתי שלה.`);
    if (S.roll) notes.push("כאן מגלגלים את כרטיס ההרפתקה: קובייה אחת לכל תכונה, ועוד 6.");
    if (notes.length) out.push(`<p class="note">${notes.join(" ")}</p>`);

    if (S.post) {
      const P = bySlug[S.post];
      if (!P) throw new Error(`section ${n} points at an unknown post: ${S.post}`);
      out.push(`<p class="vol"><span class="lbl">הכרך של הסעיף:</span> <a href="${postUrl(P.s)}" dir="auto">${esc(P.t)}</a><br>${esc(P.one)}</p>`);
    }

    if (S.test) {
      const T = S.test;
      out.push(`<p class="test">${esc(T.l)}: גלגלו שתי קוביות. אם הסכום לא עולה על ה${STATS[T.k]} שלכם, ${go(T.pass)}. אחרת, ${go(T.fail)}.</p>`);
    }

    const choices = (S.c || []).map((c) => {
      let extra = "";
      if (c.need === "keysAll") extra += " (רק עם שלושת המפתחות)";
      if (c.need === "team3") extra += " (אחרי שלוש פינות בחדר הצוות)";
      if (c.needRoll) extra += " (אחרי שגלגלתם את הכרטיס)";
      if (c.gain) extra += ` (ותקבלו: ${esc(c.gain)})`;
      return `<li>אם תבחרו ${esc(c.l)}${extra}, ${go(c.to)}.</li>`;
    });
    if (choices.length) out.push(`<ul class="choices">\n${choices.join("\n")}\n</ul>`);
    if (S.end) out.push(`<p class="end">סוף ההרפתקה. <a href="#s-1">להתחיל מחדש</a></p>`);
    out.push("</section>");
    return out.join("\n");
  });

  const posts = [...POSTS].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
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

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const result = build(html);
if (process.argv.includes("--check")) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (current !== result) {
    console.error("book.html is out of date. Run: node scripts/print-edition.js");
    process.exit(1);
  }
  console.log("book.html is up to date.");
} else {
  fs.writeFileSync(OUT, result);
  console.log(`wrote ${path.relative(process.cwd(), OUT)}`);
}
