// Optional local smoke check using an existing Playwright installation.
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const url = "http://127.0.0.1:8743",
    errors = [];
  try {
    for (const [width, colorScheme] of [
      [1440, "light"],
      [320, "dark"],
      [320, "light"],
      [1440, "dark"],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height: width === 320 ? 740 : 960 },
        colorScheme,
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(5000);
      page.on("pageerror", (err) => errors.push(err.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      const capture = async (name) => {
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          "overflow " + name,
        );
        if (process.env.STUDIO_CAPTURE)
          await page.screenshot({
            path: path.join(
              process.env.STUDIO_CAPTURE,
              name + "-" + width + "-" + colorScheme + ".png",
            ),
            animations: "disabled",
          });
      };
      await page.goto(url + "/demo/");
      for (const code of ["uk", "pl", "de", "es", "en"]) {
        await page.locator("#choose-button").press("Enter");
        await page.locator("button[lang=" + code + "]").press("Enter");
        assert.equal(await page.locator("html").getAttribute("lang"), code);
        assert.equal(
          await page.evaluate(() => document.activeElement.id),
          "choose-button",
        );
        await capture("demo-" + code);
        await page.keyboard.press("Enter");
        assert.equal(
          await page.locator("button[aria-pressed=true]").getAttribute("lang"),
          code,
        );
        if (code === "de") await capture("demo-open");
        await page.keyboard.press("Escape");
        assert.equal(
          await page.evaluate(() => document.activeElement.id),
          "choose-button",
        );
      }
      if (!process.argv.includes("--demo")) {
        await page.goto(url);
        await page.locator("#main h1").waitFor();
        await capture("overview");
        for (const name of [
          "factory",
          "engineering",
          "models",
          "meetings",
          "analytics",
          "growth",
          "decisions",
          "skills",
          "inbox",
        ]) {
          await page.goto(url + "/#" + name);
          await page.locator("main[data-view=" + name + "]").waitFor();
          await capture(name);
          if (name === "factory") {
            await page.locator("[data-person]").first().press("Enter");
            await page.locator("dialog[open]").waitFor();
            await page.keyboard.press("Escape");
          }
        }
      }
      await page.close();
      console.log("PASS", width, colorScheme);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
