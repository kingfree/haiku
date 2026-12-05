import { expect, open, test } from "nsh/test";

const entry = "./fixtures/HomeDiscoverPerfFixture.tsx";

test("hero poster uses compact height and always switches via dropdown when count > 1", async () => {
  const app = await open(entry, { platform: "android", width: 405, height: 875 });
  await app.waitFor("id:hero-poster-stage");

  // Compact poster geometry keeps more discovery content visible above the fold.
  const box = app.layout("id:hero-poster-stage");
  expect(box).not.toBeNull();
  expect(box!.height).toBeLessThanOrEqual(220);
  expect(box!.height).toBeGreaterThanOrEqual(188);

  // 3 entries (formerly a segmented tablist) must render the unified dropdown trigger instead.
  expect(app.shows("id:hero-poster-dropdown")).toBe(true);
  expect(app.count("role:tablist")).toBe(0);

  await app.press("id:hero-poster-dropdown");
  await app.waitFor("role:menu >> text:海报入口 3");
  await app.press("role:menu >> text:海报入口 3");
  await app.waitUntil(() => app.shows("role:button[切换推荐海报，当前海报入口 3]"));

  // 6 entries also switch cleanly through the same dropdown without horizontal overflow.
  await app.press("id:count-6");
  await app.waitFor("id:hero-poster-dropdown");
  await app.press("id:hero-poster-dropdown");
  await app.waitFor("role:menu >> text:海报入口 6");
  await app.press("role:menu >> text:海报入口 6");
  await app.waitUntil(() => app.shows("role:button[切换推荐海报，当前海报入口 6]"));

  // A single entry hides the switcher pill completely so there is no empty padding chrome.
  await app.press("id:count-1");
  await app.waitUntil(() => !app.shows("id:hero-poster-dropdown"));
});

test("tab glass omits nested backdropFilter and all editorial rows stay virtualized with stable identity", async () => {
  const app = await open(entry, { platform: "android", width: 405, height: 875 });
  await app.waitFor("id:diag-glass");

  // Nested tab pill inside an already-blurred capsule must not add a second backdrop blur pass.
  expect(app.shows("text:tabBlur:none|floatBlur:true")).toBe(true);

  // Non-feed shelves + packed [1, 2, 2] editorial feed rows all live in one virtualized list,
  // and consecutive track shelves alternate between ambient cards and poster strips.
  expect(app.shows("text:total:6|tracks:ambient,poster|feed:spotlight:1,pair-left:2,pair-right:2")).toBe(true);

  // Appending continuation pages retains existing row object identity so recycled cells do not thrash.
  await app.press("id:append-feed");
  await app.waitFor("text:stable:7");
});
