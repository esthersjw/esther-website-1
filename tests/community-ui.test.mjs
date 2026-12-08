import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { fileURLToPath } from "node:url";
const project = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM('<!doctype html><div id="root"></div>', {
  url: "https://hiesther.me/whiteboard.html",
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "Element",
  "Event",
  "MouseEvent",
  "localStorage",
  "MutationObserver",
])
  globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
window.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});
HTMLElement.prototype.getBoundingClientRect = () => ({
  x: 0,
  y: 0,
  left: 0,
  top: 0,
  right: 1100,
  bottom: 700,
  width: 1100,
  height: 700,
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// Node BroadcastChannel keeps a process alive; jsdom models one browser window.
globalThis.BroadcastChannel = undefined;
const uid = "00000000-0000-4000-8000-000000000001";
let cards = [],
  isAdmin = false,
  paused = false,
  failSubmit = false,
  offline = false,
  copied = "";
Object.defineProperty(navigator, "clipboard", {
  value: {
    writeText: async (text) => {
      copied = text;
    },
  },
});
const token = `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ sub: uid, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })).toString("base64url")}.test`;
globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  const data = options.body ? JSON.parse(options.body) : {};
  const ok = (body) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  if (url.includes("/auth/v1/signup"))
    return ok({
      access_token: token,
      refresh_token: "refresh",
      token_type: "bearer",
      expires_in: 3600,
      user: { id: uid, is_anonymous: true },
    });
  if (url.includes("/rpc/wb_community_state")) {
    if (offline) throw new Error("offline");
    return ok({ cards, isAdmin, paused });
  }
  if (url.includes("/rpc/wb_community_submit")) {
    if (failSubmit)
      return new Response(
        JSON.stringify({ message: "先休息一下，30 秒后再贴吧" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    const card = {
      id: data.p_id || crypto.randomUUID(),
      owner: uid,
      kind: data.p_kind,
      emoji: data.p_emoji,
      name: data.p_name,
      text: data.p_text,
      color: data.p_color,
      status: data.p_kind === "sticker" ? "approved" : "pending",
    };
    cards = [...cards.filter((x) => x.id !== card.id), card];
    return ok(card);
  }
  if (url.includes("/rpc/wb_community_moderate")) {
    cards = cards.map((card) =>
      card.id === data.p_id ? { ...card, status: data.p_status } : card,
    );
    return ok(null);
  }
  if (url.includes("/rpc/wb_community_pause")) {
    paused = data.p_paused;
    return ok(null);
  }
  throw new Error(`Unexpected request ${url}`);
};
const React = (await import("react")).default;
const { createRoot } = await import("react-dom/client");
const { createServer } = await import("vite");
const server = await createServer({
  root: project,
  server: { middlewareMode: true },
  appType: "custom",
});
const { default: App } = await server.ssrLoadModule(
  "/src/whiteboard/WhiteboardApp.jsx",
);
const root = createRoot(document.getElementById("root"));
const flush = () => new Promise((resolve) => setTimeout(resolve, 30));
async function act(fn) {
  await React.act(async () => {
    await fn();
    await flush();
  });
}
const buttons = (text) =>
  [...document.querySelectorAll("button")].filter(
    (button) => button.textContent.trim() === text,
  );
async function click(text) {
  const button = buttons(text)[0];
  assert.ok(button, `Missing button: ${text}`);
  await act(() => button.click());
}
async function input(selector, value) {
  await act(() => {
    const el = document.querySelector(selector);
    const prototype =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
let n = 0;
const check = (name, cond) => {
  assert.ok(cond, name);
  console.log("PASS", name);
  n++;
};
try {
  await act(() => root.render(React.createElement(App)));
  check("connected wall enables posting", !buttons("😆 贴纸")[0].disabled);
  check(
    "all 38 archived cards remain",
    document.querySelectorAll(".wb-card").length === 38,
  );
  await click("😆 贴纸");
  check(
    "composer exposes exactly 16 curated stickers",
    document.querySelectorAll(".wb-emoji-grid button").length === 16,
  );
  await click("贴上去 ✨");
  check(
    "successful sticker shown on shared wall",
    document.querySelectorAll(".wb-guest-grid .wb-guest-card").length === 1,
  );
  await click("✍️ 留言");
  await input("#guest-text", "这是一条待审核留言");
  await click("提交审核 ✨");
  check(
    "pending text not shown on public canvas",
    !document
      .querySelector(".wb-community-zone")
      .textContent.includes("这是一条待审核留言"),
  );
  check(
    "author gets pending confirmation",
    document.querySelector("[role=dialog]").textContent.includes("待审核") &&
      document
        .querySelector("[role=dialog]")
        .textContent.includes("这是一条待审核留言"),
  );
  await click("关闭");
  await click("✍️ 留言");
  await input("#guest-text", "失败时不要丢掉这条留言");
  failSubmit = true;
  await click("提交审核 ✨");
  check(
    "server failure preserves draft and composer",
    document.querySelector("#guest-text")?.value === "失败时不要丢掉这条留言",
  );
  check(
    "server rate-limit error is visible",
    document.querySelector("[role=alert]")?.textContent.includes("30 秒"),
  );
  await click("取消");
  failSubmit = false;
  isAdmin = true;
  await act(() => window.dispatchEvent(new Event("focus")));
  await click("审核 1");
  check(
    "admin sees review queue",
    document
      .querySelector("[role=dialog]")
      .textContent.includes("这是一条待审核留言"),
  );
  await click("通过");
  check(
    "approval publishes the message",
    document
      .querySelector(".wb-community-zone")
      .textContent.includes("这是一条待审核留言"),
  );
  await click("暂停新投稿");
  check(
    "pause disables posting and explains state",
    buttons("😆 贴纸")[0].disabled &&
      document
        .querySelector(".wb-community-banner")
        .textContent.includes("暂停"),
  );
  await click("恢复投稿");
  check("resume enables posting", !buttons("😆 贴纸")[0].disabled);
  await click("关闭");
  await click("分享");
  await click("复制链接");
  check(
    "share copies the public wall URL",
    copied === "https://hiesther.me/#system",
  );
  await click("关闭");
  offline = true;
  await act(() => window.dispatchEvent(new Event("focus")));
  check("connection loss disables posting", buttons("😆 贴纸")[0].disabled);
  check(
    "archive stays visible while offline",
    document.querySelectorAll(".wb-card").length === 38,
  );
  offline = false;
  await click("重新连接");
  check("retry restores posting", !buttons("😆 贴纸")[0].disabled);
  console.log(
    `\n${n} React DOM flow checks passed; backend responses mocked, no production writes.`,
  );
} finally {
  await act(() => root.unmount());
  await (
    await server.ssrLoadModule("/src/whiteboard/data.js")
  )
    .getSb()
    .auth.stopAutoRefresh();
  await server.close();
  window.close();
}
