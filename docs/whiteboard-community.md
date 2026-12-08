# 共享白板：受控互动上线与管理

当前实现保留 `snapshot.json` 的 38 张卡片、46 票，新投稿独立保存到 `wb_community_cards`。旧内容保持只读。主页及其他作品页不变。

## 互动规则

- 16 个精选表情贴纸，即贴即见，不接受上传、链接或自定义表情；贴纸昵称由服务端清空。
- 留言 1–80 个 Unicode 字符，昵称最多 12 字，全部先审核。修改已通过留言后重新审核。
- 每个匿名身份每天最多提交 5 次，包含修改和已删除的投稿；间隔至少 30 秒。每日按 Asia/Bangkok 零点重置。
- 已展示最多 120 张，待审核最多 200 张；服务端串行锁保证并发请求也不能突破配额。
- 作者只能修改或删除自己的新投稿；已隐藏内容不能直接重新发布。
- 新内容在独立访客区自动排列，访客不能移动卡片或改变尺寸。手机上改为单列。
- 页面每 10 秒以及重新激活时刷新；隐藏内容最迟在下次成功刷新后移除。
- 数据库不可用时保留原白板，显示重连提示并禁用投稿，不会假装提交成功或写到只有自己能看到的本地存储。
- 匿名身份依赖当前浏览器的会话。清除数据或换设备会获得新身份，配额因此属于基础防刷，不能阻止有意绕过身份限制。若出现持续攻击，可暂停投稿并为 Supabase Anonymous Sign-in 加验证码。

## 上线顺序

1. 在 Supabase Dashboard 找到原项目 `fnnyaroicflzmjuvtemc`。若暂停，先恢复。若项目已删除，需要创建替代项目。
2. 备份数据库。已有项目应已执行 `supabase/setup.sql`；新项目先执行该文件。
3. 在 SQL Editor 执行 `supabase/community.sql`。迁移可重复执行，不删除旧数据；会撤销旧 `wb_cards`、`wb_votes`、`wb_strokes` 的访客写入权限，关闭旧页面/接口的绕过路径。
4. 确认 Authentication → Providers 中允许 Anonymous Sign-ins。
5. 为管理者准备一个已验证邮箱的 Supabase Auth 用户，可在 Authentication → Users 中邀请。确认该邮箱所有权后，在 SQL Editor 登记对应 uid：

   ```sql
   insert into public.wb_admins(uid)
   select id::text from auth.users
   where lower(email) = lower('替换为管理者邮箱') and email_confirmed_at is not null
   on conflict do nothing;
   ```

   Dashboard 登录身份与网站 Auth 用户身份不同，不能直接混用。
6. 在 Authentication → URL Configuration 设置 Site URL 为 `https://hiesther.me`，允许 Redirect URL `https://hiesther.me/whiteboard.html?manage=1`。管理员登录使用已有用户的邮件链接，不公开注册新邮箱用户。检查邮件发送配置有效。
7. 如果使用新项目，在 GitHub Pages 的构建环境提供 `VITE_WB_SUPABASE_URL` 和 `VITE_WB_SUPABASE_ANON_KEY`（公开 anon/publishable key，绝不能使用 service-role key）；或者更新 data.js 的公开默认值。
8. 后端规则部署并验证后，再合并当前分支到 main。现有 `.github/workflows` 会构建并发布 GitHub Pages。
9. 上线用两个不同浏览器会话确认：贴纸能共享、留言只在作者的“我的投稿”和管理员“审核”中可见、通过后公开、隐藏后消失、暂停后无法提交。

## 日常管理

打开 `https://hiesther.me/whiteboard.html?manage=1`，用已登记邮箱接收登录链接。登录后“管理”变成“审核”，可通过或隐藏留言、恢复隐藏内容、暂停或恢复投稿。已展示贴纸和留言也有管理员“隐藏”按钮。

通过邮箱登录会切换身份，因此原先以匿名身份发布的投稿仍归原匿名身份；管理员仍可审核/隐藏它们。不要将匿名 uid 当作长期唯一的管理凭据。

## 验证

```bash
npm ci
npm test
npm run build
```

`npm test` 先在内存 PostgreSQL（PGlite）中执行原始数据库迁移。模拟 Supabase 的 auth.uid/anon/authenticated 角色，验证真实 SQL 的权限和审核规则，不创建线上测试用户、不修改线上数据。随后在 jsdom 中操作真实 React 组件，验证 16 项贴纸、待审、错误反馈、审核、暂停恢复、分享及重连流程（后端响应模拟）。不覆盖 Supabase Dashboard 配置、生产连接或实际浏览器视觉效果。
