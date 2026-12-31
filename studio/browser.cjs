// Optional local smoke check using an existing Playwright installation.
const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path");
(async () => {
  const fs = require("node:fs"),
    crypto = require("node:crypto");
  const git = (...args) =>
    require("node:child_process").execFileSync("git", args, { cwd: __dirname });
  const digest = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const manifest = {
    head: git("rev-parse", "HEAD").toString().trim(),
    assets: {},
    captures: {},
    interactions: [],
  };
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const url = "http://127.0.0.1:8743",
    errors = [];
  try {
    for (const file of [
      "web/index.html",
      "web/app.css",
      "web/app.js",
      "web/workspace.js",
      "web/workspace.css",
      "web/founder.svg",
      ...Array.from(
        { length: 21 },
        (_, i) => "web/avatars/" + (i + 1) + ".webp",
      ),
      "demo/index.html",
      "demo/demo.js",
      "demo/demo.css",
    ]) {
      const route =
        "/" + file.replace(/^web\//, "").replace(/index\.html$/, "");
      const response = await fetch(url + route);
      assert(response.ok);
      const hash = digest(Buffer.from(await response.arrayBuffer()));
      assert.equal(
        hash,
        digest(git("show", "HEAD:studio/" + file)),
        "installed asset differs from HEAD: " + file,
      );
      manifest.assets[file] = hash;
    }
    for (const [width, colorScheme] of [
      [1440, "light"],
      [390, "light"],
      [390, "dark"],
      [320, "dark"],
      [320, "light"],
      [1440, "dark"],
    ]) {
      const page = await browser.newPage({
        viewport: {
          width,
          height: width === 390 ? 844 : width === 320 ? 740 : 960,
        },
        colorScheme,
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(5000);
      page.on("pageerror", (err) => errors.push(err.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      const capture = async (name, fullPage = false) => {
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          "overflow " + name,
        );
        if (process.env.STUDIO_CAPTURE) {
          // A route change can finish before the local portraits have decoded.
          await page
            .locator("img.face")
            .evaluateAll((images) =>
              Promise.all(images.map((img) => img.decode())),
            );
          const image = await page.screenshot({
            path: path.join(
              process.env.STUDIO_CAPTURE,
              name + "-" + width + "-" + colorScheme + ".png",
            ),
            animations: "disabled",
            fullPage,
          });
          manifest.captures[name + "-" + width + "-" + colorScheme + ".png"] =
            digest(image);
        }
      };
      await page.goto(url + "/demo/");
      assert.equal(await page.locator("html").getAttribute("lang"), "en");
      await capture("demo-initial");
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
        await capture("demo-options-" + code);
        if (code === "de") await capture("demo-open");
        await page.keyboard.press("Escape");
        if (code === "es") await capture("demo-return");
        assert.equal(
          await page.evaluate(() => document.activeElement.id),
          "choose-button",
        );
      }
      if (!process.argv.includes("--demo")) {
        let release;
        const wait = new Promise((resolve) => {
          release = resolve;
        });
        await page.route("**/data", async (route) => {
          await wait;
          await route.fulfill({
            status: 200,
            body: "invalid fixture",
            contentType: "application/json",
          });
        });
        await page.goto(url);
        await page.locator("[role=status]").waitFor();
        await capture("loading");
        release();
        await page.locator("[role=alert]").waitFor();
        await capture("error");
        await page.unroute("**/data");
        await page.getByRole("button", { name: "Reload records" }).click();
        await page.locator("#main h1").waitFor();
        await capture("overview");
        await capture("full-overview", true);
        if (width <= 390) {
          await page.locator("#menu").click();
          await page.locator("nav").waitFor();
          await capture("navigation");
          await page.keyboard.press("Escape");
          await page.locator("nav").waitFor({ state: "hidden" });
        }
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
          if (name === "meetings" && (await page.locator("article").count()))
            assert(
              !/^(# |\*\*)/m.test(
                await page.locator("article").first().innerText(),
              ),
            );
          if (name === "models") {
            assert(
              await page
                .locator(".stat strong")
                .evaluateAll((nodes) =>
                  nodes.every(
                    (el) =>
                      el.offsetHeight <=
                      parseFloat(getComputedStyle(el).lineHeight) + 1,
                  ),
                ),
              "Multiline token count",
            );
          }
          await capture(name);
          await capture("full-" + name, true);
          if (name === "meetings" && (await page.locator("#session").count())) {
            const receipt = page.locator("main [data-source]").last();
            if (await receipt.count()) {
              await receipt.press("Enter");
              await page.locator("dialog[open]").waitFor();
              await capture("last-contribution");
              await page.keyboard.press("Escape");
              assert(
                await receipt.evaluate(
                  (node) => document.activeElement === node,
                ),
              );
            }
            await page.click('[data-room="Full discussion"]');
            await capture("discussion");
            await capture("full-discussion", true);
            await page.click('[data-room="Decisions and follow-up"]');
            await capture("follow-up");
            const week = await page
              .locator("#session option")
              .evaluateAll(
                (nodes) => nodes.find((x) => x.value.includes("weekly"))?.value,
              );
            if (week) {
              await page.selectOption("#session", week);
              await page.click('[data-room="Executive summary"]');
              await capture("weekly-selected");
              await page.click('[data-room="Full discussion"]');
              if (await page.locator("#topic").count()) {
                await page.selectOption("#topic", { index: 1 });
                await capture("topic");
              }
            }
          }
          if (name === "factory") {
            const first = page.locator(".orgtree [data-person]").first();
            await first.press("Enter");
            await page.locator("dialog[open] .profile").waitFor();
            await capture("profile");
            await page.keyboard.press("Escape");
            assert(await first.evaluate((el) => el === document.activeElement));
            await capture("factory-return");
            assert(
              await page.evaluate(
                () => matchMedia("(prefers-reduced-motion: reduce)").matches,
              ),
            );
            if (width === 390)
              assert(
                await page
                  .locator(".orgpad")
                  .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
              );
            await page.selectOption("#dept", "Engineering");
            await page
              .getByRole("button", { name: "Zoom in", exact: true })
              .press("Enter");
            assert.equal(
              await page.locator('[data-zoom="0"]').textContent(),
              "110%",
            );
            await page
              .getByRole("button", { name: "Reset zoom", exact: true })
              .press("Enter");
            await page.click('[data-dept="Engineering"]');
            assert.equal(await page.locator(".branch .member").count(), 0);
            await page.click('[data-factory="Gallery"]');
            const faces = await page
              .locator(".gallery img")
              .evaluateAll(async (els) => {
                await Promise.all(els.map((e) => e.decode()));
                return els.map((e) => e.src);
              });
            assert.equal(new Set(faces).size, 21);
            await capture("gallery", true);
            await page.click('[data-factory="Live operations"]');
            await capture("live");
            assert.equal(
              await page
                .locator('[data-factory="Live operations"]')
                .getAttribute("aria-pressed"),
              "true",
            );
            await page.click('[data-factory="Historical workflow"]');
            if (await page.locator("#history").count()) {
              const option = await page
                .locator("#history option")
                .evaluateAll(
                  (nodes) =>
                    nodes.filter((x) => x.value.startsWith("cmd-")).at(-1)
                      ?.value,
                );
              if (option) await page.selectOption("#history", option);
              await page.locator("#scrub").press("End");
              await page
                .locator(".checkpoint[aria-pressed=true]:last-child")
                .waitFor();
              await capture("history");
              await capture("full-history", true);
            }
            await page.click("#compose");
            assert(
              await page
                .getByRole("textbox", { name: "Request", exact: true })
                .evaluate((n) => n === document.activeElement),
            );
            await page.locator("#instructions").fill("Оцініть пріоритети Veil");
            await capture("command");
            await page.keyboard.press("Escape");
          }
          if (name === "analytics") {
            const table = page
              .getByRole("region", { name: "Aggregate report table" })
              .last();
            await table.focus();
            assert(await table.evaluate((el) => el === document.activeElement));
            if (width <= 390)
              assert(
                await table.evaluate(
                  (el) => el.scrollWidth <= el.clientWidth + 1,
                ),
              );
            await capture("report-table");
            if (width === 390) {
              await page.evaluate(() => {
                D.business.refreshedAt = null;
                render();
              });
              await page.locator("[data-read]").waitFor();
              await capture("isolated-stale");
              await page.locator("[data-read]").press("Enter");
              await page.waitForFunction(
                () => D.business.refreshedAt !== null || !D.signals.reportSync,
              );
            }
            for (const period of ["7 days", "90 days", "Lifetime"]) {
              await page.click('[data-range="' + period + '"]');
              assert.equal(
                await page
                  .locator("[data-range][aria-pressed=true]")
                  .innerText(),
                period,
              );
            }
            const [file] = await Promise.all([
              page.waitForEvent("download"),
              page.click("[data-export]"),
            ]);
            assert(file.suggestedFilename().endsWith(".csv"));
          }
          if (name === "decisions") {
            await page.fill("#findDecision", "Apple");
            await capture("journal-search");
          }
        }
      }
      if (!process.argv.includes("--demo"))
        manifest.interactions.push({
          width,
          colorScheme,
          checks:
            "Loading, invalid JSON, retry, keyboard activation and focus return, department filter, 110% zoom and reset, collapse, 21 unique images decoded, selected Live tab, timeline End, command label and focus, focusable table, interval switch and CSV download",
          narrow:
            width === 390
              ? "No org overflow, isolated stale state and local reload"
              : "Not applicable",
          reducedMotion: true,
        });
      await page.close();
      console.log("PASS", width, colorScheme);
    }
    assert.deepEqual(errors, []);
    if (process.env.STUDIO_CAPTURE)
      fs.writeFileSync(
        path.join(process.env.STUDIO_CAPTURE, "manifest.json"),
        JSON.stringify(manifest, null, 2),
      );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
