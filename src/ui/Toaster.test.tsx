import { expect, open, test } from "nsh/test";

const entry = "./fixtures/ToasterFixture.tsx";

test("toast shows at the shell root and its action works", async () => {
  const app = await open(entry, { platform: "macos", width: 1200, height: 800 });
  await app.press("id:show");
  await app.waitFor("id:toast-t");
  expect(app.shows("text:外层提示")).toBe(true);
  await app.press("text:处理");
  await app.waitFor("text:已处理 1");
});

test("toast renders above an open Dialog and returns to the root after it closes", async () => {
  const app = await open(entry, { platform: "macos", width: 1200, height: 800 });
  await app.press("id:open");
  await app.press("id:show-inner");
  await app.waitFor("text:弹窗内提示");
  // Covered by the modal's backdrop, this press would fail with ERR_NSH_TEST_COVERED.
  await app.press("text:处理");
  await app.waitUntil(() => !app.shows("text:弹窗内提示"));
  await app.press("id:show-inner");
  await app.press("id:close");
  await app.waitFor("text:弹窗内提示");
  await app.press("text:处理");
  await app.waitFor("text:已处理 2");
});
