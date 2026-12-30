"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

export function EmailModal({
  documentId,
  defaultEmail,
  onClose,
}: {
  documentId: string;
  defaultEmail: string;
  onClose: () => void;
}) {
  const email = defaultEmail;
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ ok: boolean; message: string }>("/api/email", {
        method: "POST",
        body: JSON.stringify({ documentId, email }),
      });
      setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2>Email to Myself</h2>
        <div className="field">
          <label htmlFor="email-to">Your email address</label>
          <input id="email-to" value={email} readOnly />
        </div>
        {message ? <p className="help">{message}</p> : null}
        <button className="big-btn" disabled={busy} onClick={send}>
          {busy ? "Sending..." : "Send PDF"}
        </button>
        <button className="ghost-btn" style={{ width: "100%", marginTop: 8 }} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

export function MondayModal({
  documentId,
  onClose,
}: {
  documentId: string;
  onClose: () => void;
}) {
  const [boards, setBoards] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<{ id: string; name: string }[]>([]);
  const [boardId, setBoardId] = useState("");
  const [itemId, setItemId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ configured: boolean; boards: { id: string; name: string }[]; message?: string }>(
      "/api/monday/boards",
    )
      .then((data) => {
        setBoards(data.boards);
        if (data.message) setMessage(data.message);
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : "Could not load Monday.com.");
      });
  }, []);

  useEffect(() => {
    if (!boardId) {
      setItems([]);
      return;
    }
    api<{ items: { id: string; name: string }[]; message?: string }>(
      `/api/monday/items?boardId=${encodeURIComponent(boardId)}`,
    )
      .then((data) => {
        setItems(data.items);
        if (data.message) setMessage(data.message);
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : "Could not load items.");
      });
  }, [boardId]);

  async function save() {
    setBusy(true);
    try {
      const result = await api<{ message: string }>("/api/monday/save", {
        method: "POST",
        body: JSON.stringify({ documentId, itemId }),
      });
      setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save to Monday.com.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2>Save to Monday.com</h2>
        <div className="field">
          <label htmlFor="monday-board">Board</label>
          <select id="monday-board" value={boardId} onChange={(event) => setBoardId(event.target.value)}>
            <option value="">Choose a board</option>
            {boards.map((board) => (
              <option key={board.id} value={board.id}>
                {board.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="monday-item">Item</label>
          <select id="monday-item" value={itemId} onChange={(event) => setItemId(event.target.value)}>
            <option value="">Choose an item</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        {message ? <p className="help">{message}</p> : null}
        <button className="big-btn" disabled={busy || !itemId} onClick={save}>
          {busy ? "Saving..." : "Save PDF to Item"}
        </button>
        <button className="ghost-btn" style={{ width: "100%", marginTop: 8 }} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
