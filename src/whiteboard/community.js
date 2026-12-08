import { getSb, initRemoteAuth } from "./data.js";

export const STICKERS = [
  "😆",
  "🥳",
  "😍",
  "🫶",
  "✨",
  "🌷",
  "🍀",
  "☕",
  "🐶",
  "🐱",
  "🚀",
  "🎉",
  "❤️",
  "👍",
  "😎",
  "🤔",
];
export const COLORS = [
  "#ffd166",
  "#ff9f9f",
  "#a8d8ff",
  "#b8f0c8",
  "#e6c9ff",
  "#ffe8a3",
];
export const MAX_MESSAGE = 80;
export const COMMUNITY_ORIGIN = { x: 2360, y: 100, w: 840 };

export function validateSubmission({
  kind,
  emoji,
  name = "",
  text = "",
  color,
}) {
  if (!["sticker", "message"].includes(kind))
    throw new Error("请选择贴纸或留言");
  if (kind === "sticker" && !STICKERS.includes(emoji))
    throw new Error("请从精选贴纸中选择");
  if (
    kind === "message" &&
    (!text.trim() || [...text.trim()].length > MAX_MESSAGE)
  )
    throw new Error("留言请写 1–80 字");
  if ([...name.trim()].length > 12) throw new Error("昵称最多 12 字");
  if (!COLORS.includes(color)) throw new Error("请选择卡片颜色");
}

export function submissionError(error) {
  const message = error?.message || "";
  const known = [
    "休息",
    "每天",
    "暂停",
    "已满",
    "最多",
    "精选",
    "权限",
    "不存在",
    "留言",
    "昵称",
    "类型",
    "颜色",
  ];
  return known.some((word) => message.includes(word))
    ? message
    : "暂时没有发送成功，内容还在，请稍后重试。";
}

async function rpc(name, args) {
  const { data, error } = await getSb().rpc(name, args);
  if (error) throw error;
  return data;
}

export async function connectCommunity() {
  const uid = await initRemoteAuth();
  const state = await fetchCommunity();
  return { ...state, uid };
}

export async function fetchCommunity() {
  // One server transaction returns the visible wall and the current user's queue.
  // Hidden/pending text is never sent to another visitor.
  return rpc("wb_community_state", {});
}

export async function submitCommunity(draft, id = null) {
  validateSubmission(draft);
  return rpc("wb_community_submit", {
    p_id: id,
    p_kind: draft.kind,
    p_emoji: draft.kind === "sticker" ? draft.emoji : null,
    p_name: draft.name.trim(),
    p_text: draft.kind === "message" ? draft.text.trim() : null,
    p_color: draft.color,
  });
}
export const removeCommunity = (id) => rpc("wb_community_remove", { p_id: id });
export const moderateCommunity = (id, status) =>
  rpc("wb_community_moderate", { p_id: id, p_status: status });
export const pauseCommunity = (paused) =>
  rpc("wb_community_pause", { p_paused: paused });

export async function loginManager(email) {
  const { error } = await getSb().auth.signInWithOtp({
    email: email.trim(),
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${window.location.origin}/whiteboard.html?manage=1`,
    },
  });
  if (error) throw error;
}
