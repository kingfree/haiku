import { expect, open, test } from "nsh/test";

const entry = "./fixtures/NestedDialogFixture.tsx";

test("a button opens a Dialog nested in a Dialog without rebuilding the outer content", async () => {
  const app = await open(entry, { platform: "macos", width: 1200, height: 800 });
  await app.waitFor("text:面板挂载 1 次");
  await app.press("id:login");
  await app.waitFor("text:登录弹窗");
  expect(app.texts()).toContain("面板挂载 1 次");
});

test("a menu item opens a Dialog nested in a Dialog without rebuilding the outer content", async () => {
  const app = await open(entry, { platform: "macos", width: 1200, height: 800 });
  await app.waitFor("text:面板挂载 1 次");
  await app.scroll("id:settings-scroll", 2000);
  await app.press("label:账号");
  await app.chooseMenuItem("自动化…");
  await app.waitFor("text:内层弹窗");
  expect(app.texts()).toContain("面板挂载 1 次");
});
