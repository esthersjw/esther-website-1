import React from "react";
import CardView from "./CardView.jsx";
import snapshot from "./snapshot.json";
import { Composer, GuestCard, Modal } from "./CommunityPanel.jsx";
import {
  COMMUNITY_ORIGIN as ZONE,
  connectCommunity,
  fetchCommunity,
  submitCommunity,
  removeCommunity,
  moderateCommunity,
  pauseCommunity,
  submissionError,
  loginManager,
} from "./community.js";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// Keep the entire original wall, including the original vote totals, unchanged.
const legacyCards = snapshot.cards.map((row) => {
  const card = { ...row.data, id: row.id, owner: row.owner };
  if (card.id === "seed-welcome")
    return {
      ...card,
      data: {
        ...card.data,
        body: "来跟我一起装扮QQ空间吧～\n😆 留下一张精选贴纸\n✍️ 写一句友善留言，审核后展示\n\n点击「大家的互动」去看看。新投稿可以在「我的投稿」里修改或删除。",
      },
    };
  if (card.tpl !== "vote") return card;
  return {
    ...card,
    data: {
      ...card.data,
      options: card.data.options.map((option, i) => ({
        ...option,
        votes: snapshot.votes
          .filter((vote) => vote.card_id === card.id && vote.option_index === i)
          .map((vote) => vote.voter),
      })),
    },
  };
});
const blankDraft = (kind) => ({
  kind,
  emoji: "😆",
  name: "",
  text: "",
  color: "#ffd166",
});

export default function WhiteboardApp() {
  const [state, setState] = React.useState({
    cards: [],
    paused: false,
    isAdmin: false,
  });
  const [uid, setUid] = React.useState(null);
  const [connection, setConnection] = React.useState("loading");
  const [compact, setCompact] = React.useState(
    window.matchMedia("(max-width: 640px)").matches,
  );
  const [scale, setScale] = React.useState(0.8);
  const [pan, setPan] = React.useState({ x: 40, y: 10 });
  const [composer, setComposer] = React.useState(null);
  const [panel, setPanel] = React.useState(
    new URLSearchParams(window.location.search).has("manage") ? "manage" : null,
  );
  const shareUrl = `${window.location.origin}/#system`;
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [qrSrc, setQrSrc] = React.useState(null);
  const canvasRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const movedRef = React.useRef(false);
  const busyRef = React.useRef(false);
  const requestRef = React.useRef(0);
  const mountedRef = React.useRef(false);
  const statusTimer = React.useRef(null);
  const connectedUid = React.useRef(null);

  const flash = React.useCallback((text) => {
    setNotice(text);
    clearTimeout(statusTimer.current);
    statusTimer.current = setTimeout(() => setNotice(""), 5000);
  }, []);
  const refresh = React.useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const next = connectedUid.current
        ? await fetchCommunity()
        : await connectCommunity();
      if (!mountedRef.current || request !== requestRef.current) return;
      if (next.uid) {
        connectedUid.current = next.uid;
        setUid(next.uid);
      }
      setState(next);
      setConnection("ready");
    } catch {
      if (mountedRef.current && request === requestRef.current)
        setConnection("offline");
    }
  }, []);
  React.useEffect(() => {
    mountedRef.current = true;
    refresh();
    const poll = setInterval(() => {
      if (!busyRef.current && !document.hidden) refresh();
    }, 10000);
    const focus = () => {
      if (!busyRef.current) refresh();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      mountedRef.current = false;
      ++requestRef.current;
      clearInterval(poll);
      clearTimeout(statusTimer.current);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [refresh]);

  const run = async (action, success) => {
    if (busyRef.current) return;
    busyRef.current = true;
    ++requestRef.current;
    setBusy(true);
    setError("");
    try {
      await action();
      if (success) flash(success);
      await refresh();
    } catch (e) {
      setError(submissionError(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const canPost = connection === "ready" && !state.paused;
  const approved = state.cards.filter((card) => card.status === "approved");
  const mine = state.cards.filter((card) => card.owner === uid);
  const review = state.cards.filter((card) => card.status !== "approved");
  const closeComposer = React.useCallback(() => {
    setComposer(null);
    setError("");
  }, []);
  const closePanel = React.useCallback(() => {
    setPanel(null);
    setError("");
  }, []);
  const openComposer = (kind) => {
    setError("");
    setComposer({ draft: blankDraft(kind), id: null });
  };
  const edit = (card) => {
    if (!canPost) {
      flash("投稿暂时不可用，晚点再试吧");
      return;
    }
    if (card.status === "hidden") {
      flash("这张留言已隐藏，可以删除后重新留言");
      return;
    }
    setError("");
    setComposer({
      draft: { ...blankDraft(card.kind), ...card, text: card.text || "" },
      id: card.id,
    });
  };
  const remove = (card) => {
    if (window.confirm("确定删除自己的这张卡片？"))
      run(() => removeCommunity(card.id), "已删除");
  };
  const moderate = (card, status) =>
    run(
      () => moderateCommunity(card.id, status),
      status === "approved" ? "审核通过，大家可以看到了 ✨" : "已隐藏",
    );
  const focusPoint = (x, y, w, h) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nextScale = clamp(
      Math.min((rect.width - 32) / w, (rect.height - 32) / h),
      0.2,
      1,
    );
    setScale(nextScale);
    setPan({
      x: rect.width / 2 - (x + w / 2) * nextScale,
      y: rect.height / 2 - (y + h / 2) * nextScale,
    });
  };
  const zoneWidth = compact ? 300 : ZONE.w;
  const focusGuests = () => focusPoint(ZONE.x, ZONE.y, zoneWidth, 500);
  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const change = () => setCompact(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const fitAll = () =>
    focusPoint(
      0,
      -300,
      ZONE.x + zoneWidth + 40,
      Math.max(
        1650,
        Math.ceil(approved.length / (compact ? 1 : 3)) * 200 + 600,
      ),
    );
  const startPan = (e) => {
    if (e.button !== 0 || e.target.closest("button,a,input,textarea")) return;
    dragRef.current = { x: e.clientX, y: e.clientY, pan };
  };
  React.useEffect(() => {
    const move = (e) => {
      const drag = dragRef.current;
      if (!drag) return;
      setPan({
        x: drag.pan.x + e.clientX - drag.x,
        y: drag.pan.y + e.clientY - drag.y,
      });
    };
    const up = () => {
      dragRef.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);
  React.useEffect(() => {
    const el = canvasRef.current;
    const wheel = (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      setScale((old) => {
        const next = clamp(old * (e.deltaY < 0 ? 1.1 : 0.9), 0.2, 3);
        setPan((p) => ({
          x: x - ((x - p.x) / old) * next,
          y: y - ((y - p.y) / old) * next,
        }));
        return next;
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const guestProps = {
    busy,
    onEdit: edit,
    onRemove: remove,
    onModerate: moderate,
  };

  return (
    <div className="wb-app">
      <div className="wb-toolbar">
        <div className="wb-logo">
          <div className="wb-logo-icon">E</div>
          <span>共享白板</span>
        </div>
        <button
          className="wb-tb-btn wb-tb-primary"
          disabled={!canPost}
          onClick={() => openComposer("sticker")}
        >
          😆 贴纸
        </button>
        <button
          className="wb-tb-btn"
          disabled={!canPost}
          onClick={() => openComposer("message")}
        >
          ✍️ 留言
        </button>
        <button className="wb-tb-btn" onClick={focusGuests}>
          大家的互动
        </button>
        <button
          className="wb-tb-btn"
          disabled={connection !== "ready"}
          onClick={() => {
            setError("");
            setPanel("mine");
          }}
        >
          我的投稿{mine.length ? ` ${mine.length}` : ""}
        </button>
        <button
          className="wb-tb-btn"
          onClick={() => {
            setError("");
            setPanel("share");
          }}
        >
          分享
        </button>
        <div className="wb-tb-spacer" />
        <button
          className="wb-tb-btn wb-manage-btn"
          onClick={() => {
            setError("");
            setPanel("manage");
          }}
        >
          {state.isAdmin ? `审核 ${review.length}` : "管理"}
        </button>
        <span className="wb-zoom-pct">{Math.round(scale * 100)}%</span>
        <button
          className="wb-tb-btn wb-zoom-button"
          onClick={() => setScale((s) => clamp(s * 0.9, 0.2, 3))}
          title="缩小"
        >
          −
        </button>
        <button
          className="wb-tb-btn wb-zoom-button"
          onClick={() => setScale((s) => clamp(s * 1.1, 0.2, 3))}
          title="放大"
        >
          +
        </button>
        <button className="wb-tb-btn" onClick={fitAll} title="适应画布">
          ⊞
        </button>
      </div>
      <div className="wb-community-banner" role="status">
        {connection === "loading" ? (
          "正在连接大家的白板…"
        ) : connection === "offline" ? (
          <>
            互动暂时连接不上，原来的白板还在。
            <button onClick={refresh}>重新连接</button>
          </>
        ) : state.paused ? (
          "投稿暂时暂停，欢迎看看大家留下的内容 ✦"
        ) : (
          "贴纸即贴即见 · 留言审核后展示 · 每天最多 5 次 ✦"
        )}
      </div>
      <div className="wb-body">
        <aside className="wb-left">
          <div className="wb-left-title">✦ 卡片列表</div>
          <button className="wb-tb-btn wb-guest-shortcut" onClick={focusGuests}>
            去大家的互动区 →
          </button>
          <div className="wb-layer-list">
            {legacyCards.map((card) => (
              <button
                key={card.id}
                className="wb-layer-item"
                onClick={() =>
                  focusPoint(card.x, card.y, card.w || 300, card.h || 200)
                }
              >
                <span className="wb-layer-dot" />
                <span className="wb-layer-name">
                  {card.data?.title ||
                    card.data?.name ||
                    card.data?.caption ||
                    card.name ||
                    (card.tpl === "sticker"
                      ? `${card.data?.emoji} 贴纸`
                      : "卡片")}
                </span>
              </button>
            ))}
          </div>
        </aside>
        <div className="wb-canvas" ref={canvasRef} onPointerDown={startPan}>
          <div
            className="wb-transform"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
            }}
          >
            {legacyCards.map((card) => (
              <CardView
                key={card.id}
                card={card}
                myToken={uid || ""}
                canEdit={false}
                onPointerDown={startPan}
                onBringFront={() => {}}
                onShowQr={setQrSrc}
                movedRef={movedRef}
              />
            ))}
            <section
              className="wb-community-zone"
              style={{ left: ZONE.x, top: ZONE.y, width: zoneWidth }}
            >
              <h2>✦ 大家来踩踩</h2>
              <p className="wb-community-note">
                把可爱留在这里。精选贴纸、友善留言，一起慢慢装扮。
              </p>
              <div className="wb-guest-grid">
                {approved.map((card) => (
                  <GuestCard
                    key={card.id}
                    card={card}
                    mine={card.owner === uid}
                    admin={state.isAdmin}
                    {...guestProps}
                  />
                ))}
              </div>
              {!approved.length && (
                <p className="wb-guest-empty">
                  {connection === "ready"
                    ? "还没有新贴纸，来留下第一张吧 ✨"
                    : "连接恢复后，就能看到新贴纸了。"}
                </p>
              )}
              <button
                className="wb-tb-btn wb-tb-primary"
                disabled={!canPost}
                onClick={() => openComposer("sticker")}
              >
                ＋ 留个贴纸
              </button>
            </section>
          </div>
        </div>
      </div>
      {composer && (
        <Composer
          key={composer.id || composer.draft.kind}
          draft={composer.draft}
          busy={busy}
          error={error}
          onClose={closeComposer}
          onSubmit={(draft) =>
            run(
              async () => {
                await submitCommunity(draft, composer.id);
                setComposer(null);
                if (draft.kind === "sticker") {
                  setPanel(null);
                  focusGuests();
                } else setPanel("mine");
              },
              composer.draft.kind === "sticker"
                ? "贴纸已共享给大家 ✨"
                : "留言已提交，审核通过后展示 ✨",
            )
          }
        />
      )}
      {panel && !composer && (
        <Modal
          title={
            panel === "share"
              ? "✦ 邀请朋友来玩"
              : panel === "mine"
                ? "✦ 我的投稿"
                : state.isAdmin
                  ? "✦ 白板管理"
                  : "✦ 管理员登录"
          }
          onClose={busy ? undefined : closePanel}
        >
          {panel === "share" ? (
            <>
              <p className="wb-community-note">
                把链接发给朋友，一起来贴贴纸、留句话。
              </p>
              <input
                className="wb-modal-input"
                aria-label="白板分享链接"
                value={shareUrl}
                readOnly
                onFocus={(e) => e.target.select()}
              />
              <button
                className="wb-modal-send"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    flash("白板链接已复制 ✨");
                  } catch {
                    setError("请选中上面的链接，手动复制分享。");
                  }
                }}
              >
                复制链接
              </button>
            </>
          ) : panel === "mine" ? (
            <>
              <p className="wb-community-note">
                待审核内容只有你和管理员能看到。修改留言后需要重新审核。
              </p>
              <div className="wb-review-list">
                {mine.map((card) => (
                  <GuestCard key={card.id} card={card} mine {...guestProps} />
                ))}
              </div>
              {!mine.length && (
                <p className="wb-guest-empty">还没有投稿，选张贴纸留下来吧。</p>
              )}
            </>
          ) : state.isAdmin ? (
            <>
              <p className="wb-community-note">
                通过后公开展示，隐藏后从大家的白板移除。已展示内容也可在互动区隐藏。
              </p>
              <button
                className="wb-tb-btn"
                disabled={busy || connection !== "ready"}
                onClick={() =>
                  run(
                    () => pauseCommunity(!state.paused),
                    state.paused ? "已恢复投稿" : "已暂停投稿",
                  )
                }
              >
                {state.paused ? "恢复投稿" : "暂停新投稿"}
              </button>
              <div className="wb-review-list">
                {review.map((card) => (
                  <GuestCard key={card.id} card={card} admin {...guestProps} />
                ))}
              </div>
              {!review.length && (
                <p className="wb-guest-empty">都处理好了，没有待审核留言 ✨</p>
              )}
            </>
          ) : (
            <>
              <p className="wb-community-note">
                使用已经登记为管理员的邮箱登录。访客贴纸和留言不需要登录。
              </p>
              <label className="wb-field-label" htmlFor="manager-email">
                管理员邮箱
              </label>
              <input
                id="manager-email"
                className="wb-modal-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
              <button
                className="wb-modal-send"
                disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
                onClick={() =>
                  run(
                    () => loginManager(email),
                    "如果邮箱已登记，登录链接会发到你的邮箱。请在新窗口打开。",
                  )
                }
              >
                发送登录链接
              </button>
            </>
          )}
          {error && (
            <p className="wb-community-error" role="alert">
              {error}
            </p>
          )}
          <div className="wb-modal-actions">
            <button
              className="wb-modal-cancel"
              disabled={busy}
              onClick={closePanel}
            >
              关闭
            </button>
          </div>
        </Modal>
      )}
      {qrSrc && (
        <Modal title="📮 来加个微信吧" onClose={() => setQrSrc(null)}>
          <img className="wb-qr-img" src={qrSrc} alt="Esther 的微信二维码" />
          <p className="wb-community-note">添加时请备注来意。</p>
          <button className="wb-modal-cancel" onClick={() => setQrSrc(null)}>
            关闭
          </button>
        </Modal>
      )}
      {notice && (
        <div className="wb-toast" role="status">
          {notice}
        </div>
      )}
      {error && !panel && !composer && (
        <div className="wb-toast" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
