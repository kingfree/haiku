import { expect, open, test } from "nsh/test";

const entry = "./fixtures/AutomationFixture.tsx";

test("lists tasks with schedule, last run and switch state", async () => {
  const app = await open(entry, { platform: "macos", width: 1200, height: 800 });
  await app.press("id:open");
  await app.waitFor("text:自动化 · 喜马拉雅 · 听友289887807");
  expect(app.accessibility("label:自动领取免费听时 开关")?.checked).toBe("true");
  expect(app.accessibility("label:每日签到 开关")?.checked).toBe("false");
  expect(app.shows("text:每天 08:30 · 定时运行暂未支持，可手动运行")).toBe(true);
  await app.press("label:每日签到 开关");
  await app.waitUntil(() => app.accessibility("label:每日签到 开关")?.checked === "true");
});

test("run now toasts what was claimed, then reports nothing to do", async () => {
  const app = await open(entry, { platform: "macos", width: 1200, height: 800 });
  await app.press("id:open");
  await app.press("label:立即运行 自动领取免费听时");
  await app.waitFor("id:toast-task:zsakvo.plugin-2a6dec:claim-free-time");
  await app.waitFor("text:喜马拉雅 · 自动领取免费听时");
  await app.press("label:立即运行 自动领取免费听时");
  await app.waitFor("text:没有需要处理的内容");
  await app.waitUntil(() => app.texts().some((t) => t.includes("（手动） 成功 · 无需处理")));
});
