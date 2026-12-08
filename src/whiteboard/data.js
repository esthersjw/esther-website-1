// Public Supabase project coordinates; never put a service-role key in this file.
import { createClient } from "@supabase/supabase-js";

export const WB_CONFIG = {
  // 原白板快照保持只读；新访客内容通过 community.js 的受控 RPC 保存。
  SUPABASE_URL:
    import.meta.env.VITE_WB_SUPABASE_URL ||
    "https://fnnyaroicflzmjuvtemc.supabase.co",
  SUPABASE_ANON_KEY:
    import.meta.env.VITE_WB_SUPABASE_ANON_KEY ||
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZubnlhcm9pY2Zsem1qdXZ0ZW1jIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc1NDY1ODcsImV4cCI6MjEwMzEyMjU4N30.Eb4hdlu_5Y5ig42kaKGPgGBRrrdYhzXmIJtDIdNTGZA",
};

let sb = null;
export function getSb() {
  if (!sb)
    sb = createClient(WB_CONFIG.SUPABASE_URL, WB_CONFIG.SUPABASE_ANON_KEY, {
      global: {
        fetch: (url, options = {}) =>
          fetch(url, {
            ...options,
            signal: options.signal
              ? AbortSignal.any([options.signal, AbortSignal.timeout(12000)])
              : AbortSignal.timeout(12000),
          }),
      },
    });
  return sb;
}

// 匿名登录（首次访问自动注册一个匿名身份，会话存在 localStorage，刷新不变）
export async function initRemoteAuth() {
  const client = getSb();
  const {
    data: { session },
  } = await client.auth.getSession();
  if (session?.user) return session.user.id;
  const { data, error } = await client.auth.signInAnonymously();
  if (error) throw error;
  const uid = data.user?.id;
  if (!uid) throw new Error("anonymous sign-in returned no user");
  return uid;
}
