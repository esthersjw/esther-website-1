import React from "react";
import { COLORS, STICKERS, MAX_MESSAGE } from "./community.js";

export function Composer({ draft: initial, busy, error, onClose, onSubmit }) {
  const [draft, setDraft] = React.useState(initial);
  const change = (patch) => setDraft((old) => ({ ...old, ...patch }));
  const valid =
    draft.kind === "sticker" ||
    (draft.text.trim() && [...draft.text.trim()].length <= MAX_MESSAGE);
  return (
    <Modal
      title={
        draft.kind === "sticker" ? "😆 留下一张小贴纸" : "✍️ 给不二和大家留句话"
      }
      onClose={busy ? undefined : onClose}
    >
      <p className="wb-community-note">
        {draft.kind === "sticker"
          ? "选一张喜欢的，贴进大家的互动区。"
          : "80 字以内，审核通过后会展示给大家。请友善留言。"}
      </p>
      {draft.kind === "sticker" ? (
        <div className="wb-emoji-row wb-emoji-grid">
          {STICKERS.map((emoji) => (
            <button
              key={emoji}
              aria-label={emoji}
              aria-pressed={draft.emoji === emoji}
              className={`wb-emoji${draft.emoji === emoji ? " active" : ""}`}
              disabled={busy}
              onClick={() => change({ emoji })}
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : (
        <>
          <label className="wb-field-label" htmlFor="guest-name">
            昵称（选填）
          </label>
          <input
            id="guest-name"
            className="wb-modal-input"
            value={draft.name}
            maxLength={12}
            disabled={busy}
            placeholder="匿名也可以"
            onChange={(e) => change({ name: e.target.value })}
          />
          <label className="wb-field-label" htmlFor="guest-text">
            想说的话
          </label>
          <textarea
            id="guest-text"
            className="wb-modal-input wb-modal-textarea"
            value={draft.text}
            maxLength={160}
            disabled={busy}
            autoFocus
            onChange={(e) => change({ text: e.target.value })}
          />
          <div className="wb-community-note">
            {[...draft.text].length} / 80 字
          </div>
          <div className="wb-modal-colors">
            {COLORS.map((color) => (
              <button
                key={color}
                className={`wb-color${draft.color === color ? " active" : ""}`}
                style={{ background: color }}
                aria-label={`颜色 ${color}`}
                aria-pressed={draft.color === color}
                disabled={busy}
                onClick={() => change({ color })}
              />
            ))}
          </div>
        </>
      )}
      <p className="wb-community-note">
        每个访客每天最多 5 次，提交间隔 30 秒。修改也计入次数。
      </p>
      {error && (
        <p className="wb-community-error" role="alert">
          {error}
        </p>
      )}
      <div className="wb-modal-actions">
        <button className="wb-modal-cancel" disabled={busy} onClick={onClose}>
          取消
        </button>
        <button
          className="wb-modal-send"
          disabled={busy || !valid}
          onClick={() => onSubmit(draft)}
        >
          {busy
            ? "正在提交…"
            : draft.kind === "sticker"
              ? "贴上去 ✨"
              : "提交审核 ✨"}
        </button>
      </div>
    </Modal>
  );
}

export function GuestCard({
  card,
  mine,
  admin,
  busy,
  onEdit,
  onRemove,
  onModerate,
}) {
  return (
    <article className="wb-guest-card" style={{ background: card.color }}>
      <div className="wb-guest-heading">
        <span>
          {card.name || "匿名访客"}
          {mine ? " · 我" : ""}
        </span>
        <span>
          {
            { approved: "已展示", pending: "待审核", hidden: "已隐藏" }[
              card.status
            ]
          }
        </span>
      </div>
      {card.kind === "sticker" ? (
        <div className="wb-guest-emoji">{card.emoji}</div>
      ) : (
        <p className="wb-guest-text">{card.text}</p>
      )}
      {(mine || admin) && (
        <div className="wb-guest-actions">
          {mine && (
            <button disabled={busy} onClick={() => onEdit(card)}>
              修改
            </button>
          )}
          {mine && (
            <button disabled={busy} onClick={() => onRemove(card)}>
              删除
            </button>
          )}
          {admin && card.status !== "approved" && (
            <button
              disabled={busy}
              onClick={() => onModerate(card, "approved")}
            >
              通过
            </button>
          )}
          {admin && card.status !== "hidden" && (
            <button disabled={busy} onClick={() => onModerate(card, "hidden")}>
              隐藏
            </button>
          )}
        </div>
      )}
    </article>
  );
}

export function Modal({ title, onClose, children }) {
  const titleId = React.useId();
  const box = React.useRef(null);
  React.useEffect(() => {
    const previous = document.activeElement;
    const focusable = () => [
      ...box.current.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]",
      ),
    ];
    (
      box.current.querySelector("[autofocus]") ||
      focusable()[0] ||
      box.current
    )?.focus();
    const key = (e) => {
      if (e.key === "Escape" && onClose) {
        e.preventDefault();
        onClose();
      }
      if (e.key !== "Tab") return;
      const items = focusable();
      if (!items.length) {
        e.preventDefault();
        return;
      }
      if (e.shiftKey && document.activeElement === items[0]) {
        e.preventDefault();
        items.at(-1).focus();
      } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
        e.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div
      className="wb-modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <section
        ref={box}
        tabIndex={-1}
        className="wb-modal wb-community-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="wb-modal-title" id={titleId}>
          {title}
        </div>
        {children}
      </section>
    </div>
  );
}
