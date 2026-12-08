import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(
  process.env.PGLITE_MODULE || "@electric-sql/pglite"
);
const db = await PGlite.create();
const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const ADMIN = "00000000-0000-4000-8000-000000000003";
let count = 0;
const check = (name, condition) => {
  assert.ok(condition, name);
  console.log(`PASS ${name}`);
  count++;
};
const denied = async (name, action, pattern) => {
  await assert.rejects(action, pattern);
  console.log(`PASS ${name}`);
  count++;
};
const root = () => db.exec("reset role");
async function as(uid, role = "authenticated") {
  await root();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    uid || "",
  ]);
  await db.exec(`set role ${role}`);
}
async function state() {
  return (await db.query("select public.wb_community_state() as s")).rows[0].s;
}
async function submit(
  kind,
  text = "",
  id = null,
  emoji = "✨",
  color = "#ffd166",
) {
  return (
    await db.query(
      "select * from public.wb_community_submit($1,$2,$3,$4,$5,$6)",
      [id, kind, emoji, "访客", text, color],
    )
  ).rows[0];
}
async function age() {
  await root();
  await db.exec(
    "update public.wb_community_submissions set created_at=now()-interval '31 seconds'",
  );
}
try {
  // Supabase's roles/auth.uid are the only mocked pieces; execute the actual migration.
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
  const setup = (
    await readFile(new URL("../supabase/setup.sql", import.meta.url), "utf8")
  ).split("-- 实时同步")[0];
  await db.exec(setup);
  // Match existing Supabase grants to verify the migration really closes old writes.
  await db.exec(
    "grant all on public.wb_cards,public.wb_votes,public.wb_strokes to authenticated",
  );
  const migration = await readFile(
    new URL("../supabase/community.sql", import.meta.url),
    "utf8",
  );
  await db.exec(migration);
  await db.exec(migration);
  check("migration can safely run twice", true);
  await db.query("insert into public.wb_admins(uid) values($1)", [ADMIN]);
  await as(A);
  await denied(
    "direct writes are denied",
    () =>
      db.exec(
        `insert into public.wb_community_cards(owner,kind,emoji,color,status) values('${A}','sticker','✨','#ffd166','approved')`,
      ),
    /permission denied/,
  );
  await denied(
    "old unmoderated write path is closed",
    () =>
      db.exec(
        `insert into public.wb_cards(id,owner,data) values('bypass','${A}','{}')`,
      ),
    /permission denied/,
  );
  await denied(
    "custom stickers rejected",
    () => submit("sticker", "", null, "💩"),
    /精选/,
  );
  await denied("unknown card type rejected", () => submit("polaroid"), /类型/);
  await denied(
    "oversized text rejected",
    () => submit("message", "字".repeat(81)),
    /留言/,
  );
  await denied(
    "empty messages rejected",
    () => submit("message", "  "),
    /留言/,
  );
  await denied(
    "custom colors rejected",
    () => submit("sticker", "", null, "✨", "url(evil)"),
    /颜色/,
  );
  const sticker = await submit("sticker");
  check("curated sticker approved immediately", sticker.status === "approved");
  check(
    "stickers cannot smuggle unmoderated text via nickname",
    sticker.name === "",
  );
  await denied(
    "rapid repeated submissions rejected",
    () => submit("message", "你好"),
    /30 秒/,
  );
  await age();
  await as(A);
  const message = await submit("message", "你好，欢迎来玩");
  check("text always enters moderation", message.status === "pending");
  check(
    "author sees own pending message",
    (await state()).cards.some((c) => c.id === message.id),
  );
  await as(B);
  check(
    "other visitor cannot read pending text",
    !(await state()).cards.some((c) => c.id === message.id),
  );
  check(
    "other visitor sees approved sticker",
    (await state()).cards.some((c) => c.id === sticker.id),
  );
  await denied(
    "other visitor cannot edit card",
    () => submit("message", "偷改", message.id),
    /权限/,
  );
  await denied(
    "other visitor cannot delete card",
    () => db.query("select public.wb_community_remove($1)", [message.id]),
    /权限/,
  );
  await denied(
    "visitor cannot moderate",
    () =>
      db.query("select public.wb_community_moderate($1,'approved')", [
        message.id,
      ]),
    /权限/,
  );
  await denied(
    "visitor cannot pause posting",
    () => db.query("select public.wb_community_pause(true)"),
    /权限/,
  );
  await as(ADMIN);
  check(
    "admin can see pending queue",
    (await state()).isAdmin &&
      (await state()).cards.some((c) => c.id === message.id),
  );
  await db.query("select public.wb_community_moderate($1,'approved')", [
    message.id,
  ]);
  await as(B);
  check(
    "approved message becomes public",
    (await state()).cards.some((c) => c.id === message.id),
  );
  await age();
  await as(A);
  await submit("message", "改过的留言", message.id);
  await as(B);
  check(
    "editing approved text removes it from public wall until reviewed",
    !(await state()).cards.some((c) => c.id === message.id),
  );
  await as(ADMIN);
  await db.query("select public.wb_community_moderate($1,'hidden')", [
    message.id,
  ]);
  await age();
  await as(A);
  await denied(
    "hidden text cannot be silently republished",
    () => submit("message", "想绕过审核", message.id),
    /隐藏/,
  );
  await as(ADMIN);
  await db.query("select public.wb_community_pause(true)");
  await as(A);
  await denied("server enforces pause", () => submit("sticker"), /暂停/);
  await as(ADMIN);
  await db.query("select public.wb_community_pause(false)");
  await as(A);
  await db.query("select public.wb_community_remove($1)", [sticker.id]);
  await root();
  const ledger = (
    await db.query(
      "select count(*)::int n from public.wb_community_submissions where owner=$1",
      [A],
    )
  ).rows[0].n;
  check("deleting cards preserves submission ledger", ledger === 3);
  await age();
  await as(A);
  await submit("sticker");
  await age();
  await as(A);
  await submit("sticker");
  await age();
  await as(A);
  await denied(
    "five daily submissions include edits/deleted cards",
    () => submit("sticker"),
    /每天/,
  );
  await as(null, "anon");
  check(
    "signed-out readers see only approved content",
    (await state()).cards.every((c) => c.status === "approved"),
  );
  await denied(
    "signed-out visitors cannot call write RPC",
    () => submit("sticker"),
    /permission denied/,
  );
  await root();
  await db.exec(
    "insert into public.wb_community_cards(owner,kind,emoji,color,status) select '00000000-0000-4000-8000-000000000099','sticker','✨','#ffd166','approved' from generate_series(1,120-(select count(*)::int from public.wb_community_cards where status='approved'))",
  );
  await as(B);
  await denied(
    "approved wall has a server capacity cap",
    () => submit("sticker"),
    /已满/,
  );
  await as(ADMIN);
  await denied(
    "moderation also enforces capacity",
    () =>
      db.query("select public.wb_community_moderate($1,'approved')", [
        message.id,
      ]),
    /已满/,
  );
  console.log(
    `\n${count} checks passed against PostgreSQL (PGlite). No production data was used.`,
  );
} finally {
  await db.close();
}
