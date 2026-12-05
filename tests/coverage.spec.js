// @ts-check
// The book's rule: every one of the 42 blog posts has a section of its own, and every section works.
const { test, expect } = require("@playwright/test");
const { rolledGame, trackErrors, expectSection } = require("./helpers");

/** Reads the book's structure from the page. */
const readBook = (page) => page.evaluate(() => ({
  posts: POSTS.map((p) => p.s),
  sections: Object.fromEntries(Object.entries(SECTIONS).map(([n, S]) => [n, {
    post: S.post || null,
    to: [...(S.c || []).map((c) => c.to), ...(S.test ? [S.test.pass, S.test.fail] : [])],
    end: !!S.end,
    rack: S.art === "rack",
  }])),
  keys: Object.keys(KEYS),
  keySections: Object.entries(SECTIONS).filter(([, S]) => S.key).map(([n, S]) => [Number(n), S.key]),
}));

test.describe("book structure", () => {
  test("has 42 posts and every one of them has a section", async ({ page }) => {
    await page.goto("/");
    const { posts, sections } = await readBook(page);
    expect(posts).toHaveLength(42);
    expect(new Set(posts).size).toBe(42);

    const covered = new Set(Object.values(sections).map((s) => s.post).filter(Boolean));
    expect(posts.filter((s) => !covered.has(s)), "posts with no section").toEqual([]);
    expect([...covered].filter((s) => !posts.includes(s)), "sections pointing at unknown posts").toEqual([]);
  });

  test("every choice leads to a section that exists, and every section can be reached from section 1", async ({ page }) => {
    await page.goto("/");
    const { sections } = await readBook(page);

    const broken = Object.entries(sections).flatMap(([n, s]) => s.to.filter((t) => !(t in sections)).map((t) => `${n} -> ${t}`));
    expect(broken).toEqual([]);

    // The jars on the spice rack are links too (JAR_GO in the engine).
    const jars = [24, 17, 42, 40, 2];
    const seen = new Set([1]);
    const queue = [1];
    while (queue.length) {
      const n = queue.shift();
      const next = [...sections[n].to, ...(sections[n].rack ? jars : [])];
      for (const t of next) if (!seen.has(t) && t in sections) { seen.add(t); queue.push(t); }
    }
    const unreachable = Object.keys(sections).map(Number).filter((n) => !seen.has(n) && n !== 13);
    expect(unreachable, "sections no path leads to").toEqual([]);
  });

  test("each of the three keys sits in a section, and the ending needs all of them", async ({ page }) => {
    await page.goto("/");
    const { keys, keySections } = await readBook(page);
    expect(keys.sort()).toEqual(["arch", "dream", "team"]);
    expect([...new Set(keySections.map(([, k]) => k))].sort()).toEqual(["arch", "dream", "team"]);
    const gate = await page.evaluate(() => SECTIONS[19].c.find((c) => c.to === 44));
    expect(gate).toMatchObject({ need: "keysAll" });
  });
});

test.describe("every section renders", () => {
  test("each section shows its text, choices, and opens its own volume", async ({ page }) => {
    test.setTimeout(120_000);
    const errors = trackErrors(page);
    await page.goto("/");
    const { sections } = await readBook(page);
    const opened = new Set();
    const problems = [];

    for (const n of Object.keys(sections).map(Number)) {
      await page.evaluate(([k, g]) => localStorage.setItem(k, g), ["lm:game", JSON.stringify(rolledGame(n))]);
      await page.goto("/");
      await expectSection(page, n);
      const s = sections[n];

      const paragraphs = await page.locator("#leaves > p").count();
      if (!paragraphs) problems.push(`${n}: no text`);
      if (!s.end && n !== 9) {
        const ways = await page.locator("#gpage .choice, #gpage #roll, #gpage .jar").count();
        if (!ways) problems.push(`${n}: no way forward`);
      }

      if (s.post) {
        const vol = page.locator("#gpage .volume");
        if (await vol.getAttribute("data-open") !== s.post) { problems.push(`${n}: volume does not match its post`); continue; }
        await vol.focus();
        await vol.click({ timeout: 5000 }).catch((e) => { throw new Error(`section ${n}: ${e.message.split("\n")[0]}`); });
        await expect(page.locator("#reader")).toBeVisible();
        await expect(page.locator("#r-title")).not.toBeEmpty();
        await expect(page.locator("#r-go")).toHaveAttribute("href", `https://www.limateor.com/${s.post}/`);
        opened.add(s.post);
        await page.locator("#reader [data-close]").click();
        await expect(page.locator("#reader")).toBeHidden();
      }
    }

    expect(problems).toEqual([]);
    expect(opened.size).toBe(42);
    expect(errors).toEqual([]);
  });
});
