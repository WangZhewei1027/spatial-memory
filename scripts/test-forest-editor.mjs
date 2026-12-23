/** Forest activity creation, site editing, rules and moderation. No production data or map tiles. */
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const origin = process.env.MANAGE_TEST_ORIGIN ?? "http://localhost:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
const capture = process.env.ACTIVITY_EDITOR_SCREENSHOTS;
if (capture) await mkdir(capture, { recursive: true });
const team = "11111111-1111-4111-8111-111111111111", id = "33333333-3333-4333-8333-333333333333";
const path = "/api/activities/" + id, catalog = "/api/organizations/" + team;
const browser = await chromium.launch();
try {
  for (const [language, theme, width, role, archived] of [
    ["zh", "light", 1440, "owner"], ["en", "dark", 1100, "owner"],
    ["en", "light", 320, "owner"], ["zh", "dark", 390, "owner"],
    ["zh", "light", 1440, "viewer"], ["en", "dark", 390, "owner", true],
  ]) {
    const writable = role === "owner" && !archived;
    const locale = JSON.parse(await readFile(new URL(`../locales/${language}.json`, import.meta.url), "utf8"));
    const t = locale.activities, f = t.forest;
    const context = await browser.newContext({ viewport: { width, height: 860 }, colorScheme: theme });
    context.setDefaultTimeout(12000);
    await context.addCookies([{ name: "better-auth.session_token", value: "forest-fixture", url: origin }, { name: "language", value: language, url: origin }]);
    await context.addInitScript(theme => localStorage.setItem("theme", theme), theme);
    const location = { latitude: 31.2, longitude: 121.44 };
    const legacyStarter = { species: "question", title: "The old library", hook: "Who was here?" };
    const site = { name: "Garden", id: "site", state: "active", location, forest: { zone: "plant", capacity: 8, radiusMeters: 25, starter: legacyStarter } };
    const activity = {
      id, organization_id: team, type: "forest", name: "Forest test", config: {}, points: writable ? [] : [site], has_map_link: true,
      capabilities: { can_read: true, can_edit: role === "owner" }, state: archived ? "archived" : "active", lock_version: 1,
      updated_at: "2026-11-15T00:00:00Z",
    };
    const map = { id: "map", name: "Garden map", organization_id: team, capabilities: { can_edit: writable } };
    const placement = { id: "placement", activity_id: id, organization_id: team, workspace_name: map.name, workspace_id: map.id,
      status: "active", capabilities: { can_edit: writable }, activity_type: "forest", activity_name: activity.name };
    const records = ["tree", "leaf", "proposal"].map((kind, index) => ({
      id: "record-" + index, placement_id: placement.id, lock_version: 1, kind, location, point_id: null, created_at: "2026-11-15T00:00:00Z",
      content: kind === "leaf" ? "I remember the bridge." : kind + index, tree_title: "记忆树", species: kind === "tree" ? "memory" : null, status: kind === "proposal" ? "pending" : "visible",
    }));
    records.push({ ...records[0], id: "record-3", content: "记忆树", point_id: site.id, location: null });
    const writes = [];
    let created = !writable;
    await context.route("**/api/**", async route => {
      const req = route.request(), url = new URL(req.url()).pathname;
      if (url === "/api/errors") {
        const report = req.postDataJSON();
        errors.push([report.method, report.path, report.message].join(" "));
        console.error("Client error during forest editor test", errors.at(-1));
        return route.fulfill({ json: { ok: true } });
      }
      let data = [];
      if (req.method() !== "GET") {
        assert.ok(writable);
        const input = req.postDataJSON();
        writes.push(input);
        if (url === catalog + "/activities") {
          assert.equal(req.method(), "POST");
          assert.equal(input.type, "forest");
          assert.equal(input.workspaceId, undefined);
          assert.ok(input.idempotencyKey);
          created = true;
          data = activity;
        } else if (url === path) {
          assert.equal(req.method(), "PATCH");
          assert.equal(input.expectedLockVersion, activity.lock_version);
          activity.lock_version++;
          activity.points = input.points.map((p, i) => ({ ...p, id: p.id ?? "site-" + i }));
          activity.config = input.config;
          activity.location = input.location;
          activity.radius_meters = input.radiusMeters;
          data = activity;
        } else if (url === path + "/forest") {
          assert.equal(req.method(), "PATCH");
          const row = records.find(r => r.id === input.id);
          assert.equal(row.lock_version, input.expectedLockVersion);
          row.status = input.status;
          row.lock_version++;
          assert.ok(["visible", "hidden"].includes(input.status));
          assert.notEqual(row.kind, "proposal");
          data = { id: row.id };
        } else assert.fail("Unexpected request " + url);
      } else if (url === "/api/auth/get-session") return route.fulfill({ json: { user: { id: "fixture", name: "Fixture", email: "fixture@example.invalid" }, session: { id: "fixture", expiresAt: "2099-01-01" } } });
      else if (url === "/api/auth/role") return route.fulfill({ json: { role: "user" } });
      else if (url === "/api/organizations") data = [{ id: team, name: "Team", role, allowed_file_types: ["text"] }];
      else if (url === catalog + "/collections") data = [map];
      else if (url === catalog + "/activities") data = created ? [activity] : [];
      else if (url === path) data = activity;
      else if (url === path + "/placements") data = [placement];
      else if (url === path + "/forest") data = records;
      return route.fulfill({ json: { data, page: { hasMore: false, limit: 25, offset: 0 } } });
    });
    await context.route("**/js/viewer/index.html*", route => route.fulfill({
      contentType: "text/html",
      body: "<body>Map<script>addEventListener('message',e=>{if(e.data.type==='SET_SELECTION')document.body.dataset.selected=e.data.payload.assetIds.join()});parent.postMessage({source:'viewer',type:'VIEWER_READY'},location.origin)</script></body>",
    }));
    const errors = [];
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    const visit = async path => {
      await page.goto(origin + path + "?organizationId=" + team, { waitUntil: "networkidle" });
      await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    };
    const roleOf = (role, name) => page.getByRole(role, { name, exact: true });
    const button = name => roleOf("button", name);
    const label = name => page.getByLabel(name, { exact: true });
    const tab = name => roleOf("tab", name).click();
    const fit = async () => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (const panel of ["list", "sidebar"]) {
        const overflow = await page.locator(`[data-map-panel="${panel}"]`).evaluate(el => [el, ...el.querySelectorAll(".overflow-y-auto")].some(node => node.scrollWidth > node.clientWidth + 1));
        assert.equal(overflow, false, panel + " must fit " + width);
      }
    };
    if (writable) {
      await visit("/manage/activities");
      await page.locator(".team-library header").getByRole("button", { name: t.create, exact: true }).click();
      await label(t.name).fill(activity.name);
      await label(t.type).click();
      await roleOf("option", t.types.forest).click();
      await page.getByRole("dialog").getByRole("button", { name: t.create, exact: true }).click();
      await roleOf("link", activity.name).waitFor();
    }
    await visit("/manage/activities/" + id);
    const save = page.locator("header").getByRole("button", { name: locale.common.save, exact: true });
    const place = async (longitude, latitude) => page.frameLocator("iframe").locator("body").evaluate(
      (_, payload) => parent.postMessage({ source: "viewer", type: "LOCATION_CLICKED", payload }, location.origin), { longitude, latitude });
    if (writable) {
      assert.equal(await roleOf("tab", t.placements).getAttribute("aria-selected"), "true");
      await page.getByText(f.intro, { exact: true }).waitFor();
      await fit();
      if (capture) await page.screenshot({ path: `${capture}/forest-${language}-${width}.png`, animations: "disabled" });
      await label(t.description).fill("Open to visitors");
      await save.click();
      await page.locator("header button[type=submit]:disabled").waitFor();
      await page.waitForLoadState("networkidle");
      assert.deepEqual(writes.at(-1).points, []);
      const defaults = { maxLength: 280, plantRadiusMeters: 30, maxAccuracyMeters: 15, wiltDays: 7 };
      assert.deepEqual(activity.config, defaults);
      await tab(f.pointDetails);
      await page.getByText(f.rules, { exact: true }).click();
      assert.equal(await label(f.plantRadiusMeters).inputValue(), "30");
      assert.equal(await page.locator("#forest-initialSeeds, #forest-repliesPerSeed").count(), 0);
      await label(f.wiltDays).fill("14");
      await label(f.maxLength).fill("80");
      assert.equal(await page.locator('input[type="datetime-local"]').count(), 0);
      await label(t.participationArea).click();
      await roleOf("option", t.localArea).click();
      await place(121.465, 31.215);
      await label(t.radius).fill("5000");
      await button(f.backToSites).click();
      await button(f.addPoint).click();
      await label(f.pointName).fill("Tree plaza");
      await save.click();
      await page.getByText(f.siteLocationRequired, { exact: true }).waitFor();
      await place(121.46, 31.21);
      await label(f.capacity).fill("9");
      await label(f.starter).click();
      assert.equal(await label(f.starter).isChecked(), true);
      assert.equal(await page.locator("#forest-species, #forest-title, #forest-hook").count(), 0);
      await page.getByText(f.starterHint, { exact: true }).waitFor();
      await fit();
      for (const [zone, shift] of [["observe", 1], ["forbid", 2]]) {
        await button(f.addPoint).click();
        await label(f.pointName).fill(zone);
        await place(zone === "observe" ? 121.46 : 121.46 + shift / 100, 31.21);
        await label(f.zone).click();
        await roleOf("option", f.zones[zone]).click();
        await label(f.radiusMeters).fill("35");
        assert.equal(await label(f.starter).count(), 0);
        if (zone === "observe") {
          await save.click();
          await page.getByText(f.overlap.replace("{{name}}", "Tree plaza").replace("{{other}}", "observe"), { exact: true }).waitFor();
          await page.getByRole("button", { name: /observe/i }).first().click();
          await place(121.47, 31.21);
        }
      }
      assert.equal(writes.length, 2);
      await tab(t.records);
      await page.getByText("tree0", { exact: true }).waitFor();
      assert.equal(await page.getByText("proposal2", { exact: true }).count(), 0);
      assert.equal(await page.getByText(/121.440000.*31.200000/).count(), 2);
      assert.equal(await page.locator("article").last().getByText("记忆树", { exact: true }).count(), language === "zh" ? 1 : 0);
      await button(t.hideRecord).first().click();
      await button(t.showRecord).click();
      const message = page.locator("article").filter({ hasText: "I remember the bridge." });
      await message.getByRole("button", { name: t.hideRecord }).click();
      await message.getByRole("button", { name: t.showRecord }).waitFor();
      assert.equal(records[1].status, "hidden");
      await save.click();
      await page.locator("header button[type=submit]:disabled").waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(activity.points.length, 3);
      const savedRules = { ...defaults, maxLength: 80, wiltDays: 14 };
      assert.deepEqual(activity.config, savedRules);
      assert.equal(activity.radius_meters, 5000);
      assert.deepEqual(activity.location, { longitude: 121.465, latitude: 31.215 });
      assert.deepEqual(activity.points[0].forest, { zone: "plant", capacity: 9, radiusMeters: 30, starter: { species: "memory", title: "记忆树" } });
      assert.deepEqual(activity.points.map(p => p.forest.zone), ["plant", "observe", "forbid"]);
      assert.deepEqual(activity.points[0].location, { longitude: 121.46, latitude: 31.21 });
      assert.equal(activity.points[2].forest.radiusMeters, 35);
      await tab(t.records);
      await label(f.filter).click();
      assert.equal(await page.getByRole("option").count(), 4);
      await roleOf("option", f.kinds.leaf).click();
      await page.getByText("I remember the bridge.", { exact: true }).waitFor();
      assert.equal(await page.locator("article").getByText(/记忆树/).count(), 0);
      assert.equal(await page.getByText("tree0", { exact: true }).count(), 0);
      assert.equal(records[2].status, "pending");
      await fit();
      await tab(f.pointDetails);
      await button(f.archivePoint).click();
      await save.click();
      await page.waitForLoadState("networkidle");
      assert.equal(writes.at(-1).expectedLockVersion, 3);
      assert.equal(writes.at(-1).points[0].state, "archived");

      // Preserve historical tree settings while dropping the retired seed rules.
      activity.points = [site];
      const historicalRules = { ...savedRules, ceremonyStart: "2027-02-01T03:30:00.000Z", ceremonyEnd: "2027-02-02T03:30:00.000Z" };
      activity.config = { ...historicalRules, initialSeeds: 0, repliesPerSeed: 5 };
      await page.reload({ waitUntil: "networkidle" });
      await tab(f.pointDetails);
      await page.getByText("The old library · Who was here?", { exact: true }).waitFor();
      assert.equal(await page.locator("#forest-title, #forest-hook").count(), 0);
      await label(f.capacity).fill("10");
      await save.click();
      await page.locator("header button[type=submit]:disabled").waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(activity.points[0].forest.capacity, 10);
      assert.deepEqual(activity.points[0].forest.starter, legacyStarter);
      assert.deepEqual(activity.config, historicalRules);
    } else {
      await page.getByText("The old library · Who was here?", { exact: true }).waitFor();
      assert.equal(await page.locator("#forest-title, #forest-hook").count(), 0);
      assert.ok(await label(f.zone).isDisabled());
      assert.ok(await label(f.capacity).isDisabled());
      assert.equal(await save.count(), 0);
      assert.equal(await button(f.addPoint).count(), 0);
      await tab(t.records);
      await page.getByText("tree0", { exact: true }).waitFor();
      assert.equal(await page.getByText("proposal2", { exact: true }).count(), 0);
      assert.equal(await button(t.hideRecord).count(), 0);
      assert.deepEqual(writes, []);
    }
    await fit();
    assert.deepEqual(errors, []);
    console.log(`PASS forest editor ${language}/${theme}/${width} writable=${writable} archived=${!!archived}`);
    await context.close();
  }
} finally { await browser.close(); }
