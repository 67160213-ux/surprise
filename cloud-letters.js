(() => {
  "use strict";

  const config = window.SURPRISE_SUPABASE || {};
  const configured = typeof config.url === "string" && /^https:\/\//.test(config.url) &&
    typeof config.publishableKey === "string" && config.publishableKey.startsWith("sb_publishable_");
  const dialog = document.getElementById("cloud-letter");
  const ownerButton = document.getElementById("open-cloud-owner");
  const openButton = document.getElementById("open-letter");
  const login = document.getElementById("cloud-login");
  const create = document.getElementById("cloud-create");
  const inbox = document.getElementById("cloud-inbox");
  const status = document.getElementById("cloud-status");
  const original = document.getElementById("cloud-original");
  const reply = document.getElementById("cloud-reply");
  const owner = document.getElementById("cloud-owner");
  if (typeof dialog.showModal !== "function") {
    ownerButton.hidden = true;
    openButton.hidden = true;
    return;
  }
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const dateFormat = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short" });
  let client;
  let loading;
  let session = null;
  let ownerId = null;
  let ownerLife = 0;
  let ownerRequest = 0;
  let viewLife = 0;
  let currentInvite = "";
  let busy = false;
  const submissions = new Map();
  const savedNotes = new Map();

  const setStatus = text => { status.textContent = text; };
  const getInvite = () => {
    const params = new URLSearchParams(location.hash.slice(1));
    return params.get("mode") === "cloud" ? (params.get("invite") || "") : null;
  };
  function clearOwnerData() {
    ownerRequest++;
    session = null;
    ownerId = null;
    inbox.replaceChildren();
    login.reset(); login.elements.password.value = "";
    create.reset();
    document.getElementById("cloud-created").hidden = true;
    document.getElementById("cloud-invite-url").value = "";
    login.hidden = false; create.hidden = true;
    document.getElementById("cloud-sign-out").hidden = true;
    document.getElementById("cloud-refresh").hidden = true;
  }
  function loadSdk() {
    if (window.supabase) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js";
      script.integrity = "sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p";
      script.crossOrigin = "anonymous";
      script.onload = () => window.supabase ? resolve() : reject(new Error("SDK unavailable"));
      script.onerror = () => reject(new Error("SDK unavailable"));
      document.head.append(script);
    }).catch(error => {
      document.querySelectorAll('script[src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js"]').forEach(script => script.remove());
      loading = null;
      throw error;
    });
    return loading;
  }
  async function getClient() {
    if (!configured || location.protocol === "file:") throw new Error("unavailable");
    await loadSdk();
    if (!client) {
      client = window.supabase.createClient(config.url, config.publishableKey);
      client.auth.onAuthStateChange((event, next) => {
        const nextId = next?.user?.id || null;
        if (nextId !== ownerId || (event === "SIGNED_OUT" && ownerId !== null)) {
          ownerLife++;
          clearOwnerData();
          owner.hidden = !dialog.open || getInvite() !== null;
          if (dialog.open && !owner.hidden) setStatus(next ? "บัญชีเปลี่ยนแล้ว กรุณาเข้าสู่ระบบอีกครั้ง" : "ออกจากระบบแล้ว");
        }
        session = next;
        ownerId = nextId;
        if (next && (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
          const life = ownerLife;
          queueMicrotask(() => {
            if (life === ownerLife && dialog.open && !owner.hidden) {
              login.hidden = true; create.hidden = false;
              document.getElementById("cloud-sign-out").hidden = false;
              document.getElementById("cloud-refresh").hidden = false;
              refreshInbox();
            }
          });
        }
      });
    }
    return client;
  }
  function showCloud() {
    if (document.getElementById("letter").open) document.getElementById("letter").close();
    if (!dialog.open) dialog.showModal();
  }
  function showRows(rows) {
    inbox.replaceChildren();
    if (!rows.length) { inbox.textContent = "ยังไม่มีจดหมาย"; return; }
    for (const row of rows) {
      const section = document.createElement("section"); section.className = "letter-section";
      const heading = document.createElement("h3"); heading.textContent = row.recipient_name;
      const date = document.createElement("p"); date.className = "letter-help";
      const when = new Date(row.replied_at || row.created_at);
      const label = row.replied_at ? "ตอบแล้ว" : "รอคำตอบ";
      date.textContent = Number.isNaN(when.getTime()) ? label : `${label} · ${dateFormat.format(when)}`;
      const text = document.createElement("p"); text.textContent = row.reply || "ยังไม่มีข้อความตอบกลับ";
      section.append(heading, date, text); inbox.append(section);
    }
  }
  async function refreshInbox() {
    const life = ownerLife;
    const request = ++ownerRequest;
    const id = ownerId;
    if (!session || !id) return;
    try {
      const db = await getClient();
      const { data, error } = await db.rpc("surprise_list_letters");
      if (life !== ownerLife || request !== ownerRequest || id !== ownerId || !dialog.open || owner.hidden) return;
      if (error) throw error;
      showRows(Array.isArray(data) ? data : []);
    } catch {
      if (life === ownerLife && request === ownerRequest && id === ownerId && dialog.open && !owner.hidden) setStatus("โหลดคำตอบไม่สำเร็จ ลองใหม่อีกครั้ง");
    }
  }
  async function showOwner() {
    viewLife++;
    currentInvite = ""; reply.reset(); reply.hidden = true; original.hidden = true; original.textContent = "";
    owner.hidden = false;
    inbox.replaceChildren();
    showCloud(); setStatus("");
    if (!configured || location.protocol === "file:") {
      clearOwnerData(); owner.hidden = false;
      setStatus(location.protocol === "file:" ? "เปิดผ่าน HTTP หรือ HTTPS เพื่อใช้จดหมายบนคลาวด์" : "ยังไม่ได้ตั้งค่า Supabase"); return;
    }
    const life = ownerLife;
    try {
      const db = await getClient();
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      if (life !== ownerLife || !dialog.open || owner.hidden) return;
      const active = data.session;
      const id = active?.user?.id || null;
      if (ownerId !== id) { clearOwnerData(); ownerId = id; session = active; }
      if (active) {
        session = active; login.hidden = true; create.hidden = false;
        document.getElementById("cloud-sign-out").hidden = false;
        document.getElementById("cloud-refresh").hidden = false;
        refreshInbox();
      } else { session = null; ownerId = null; login.hidden = false; create.hidden = true; }
    } catch { if (life === ownerLife) { clearOwnerData(); owner.hidden = false; setStatus("เชื่อมต่อบริการไม่ได้ ลองใหม่อีกครั้ง"); } }
  }
  function showInvite(invite) {
    viewLife++;
    currentInvite = invite;
    owner.hidden = true;
    clearOwnerData();
    inbox.replaceChildren();
    create.reset(); document.getElementById("cloud-created").hidden = true;
    document.getElementById("cloud-invite-url").value = "";
    login.hidden = true; reply.hidden = true; original.hidden = true; original.textContent = "";
    showCloud(); setStatus("");
    if (!UUID.test(invite)) { setStatus("ลิงก์จดหมายไม่ถูกต้อง"); return; }
    if (!configured || location.protocol === "file:") { setStatus("จดหมายบนคลาวด์ยังไม่พร้อมใช้งาน"); return; }
    const saved = savedNotes.get(invite);
    if (saved !== undefined) { showSavedNote(saved); return; }
    const pending = submissions.get(invite);
    reply.reset();
    const field = reply.elements.reply_message;
    field.value = pending ? pending.message : "";
    field.readOnly = Boolean(pending?.attempted);
    if (pending?.terminal) {
      reply.hidden = true;
      setStatus("ลิงก์นี้ไม่ถูกต้องหรือถูกใช้แล้ว");
      return;
    }
    reply.hidden = false;
  }
  function showSavedNote(note) {
    original.replaceChildren();
    const heading = document.createElement("h3");
    heading.textContent = "ข้อความจากผู้เขียน";
    const message = document.createElement("p");
    message.textContent = note;
    original.append(heading, message);
    original.hidden = false;
    heading.tabIndex = -1;
    heading.focus();
    setStatus("ส่งคำตอบแล้ว");
  }
  function route(openBareOwner = false) {
    const invite = getInvite();
    if (invite !== null) {
      if (location.search) history.replaceState(null, "", `${location.pathname}${location.hash}`);
      showInvite(invite);
      return true;
    }
    const params = new URLSearchParams(location.hash.slice(1));
    const validLegacy = Boolean((params.get("to") || "").trim() && (params.get("wish") || "").trim());
    if (openBareOwner && configured && /^https?:$/.test(location.protocol) && !validLegacy && params.get("mode") !== "reply") { showOwner(); return true; }
    if (dialog.open) {
      viewLife++; currentInvite = ""; owner.hidden = true;
      reply.reset(); reply.hidden = true; original.hidden = true; original.textContent = "";
      setStatus(""); dialog.close();
    }
    return false;
  }
  ownerButton.hidden = false;
  if (getInvite() !== null) route();
  else if (configured) openButton.hidden = false;
  ownerButton.addEventListener("click", showOwner);
  window.addEventListener("hashchange", () => route(false));
  dialog.addEventListener("close", () => {
    viewLife++; currentInvite = ""; reply.hidden = true; reply.reset();
    original.hidden = true; original.textContent = ""; setStatus("");
    if (owner.hidden) inbox.replaceChildren();
  });
  login.addEventListener("submit", async event => {
    event.preventDefault(); setStatus("");
    const life = ownerLife;
    const email = login.elements.email.value;
    const password = login.elements.password.value;
    try {
      const db = await getClient();
      if (life !== ownerLife || !dialog.open || owner.hidden) return;
      const { data, error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      login.elements.password.value = "";
      if (life !== ownerLife || !dialog.open || owner.hidden) return;
      session = data.session; ownerId = data.session?.user?.id || null;
      login.hidden = true; create.hidden = false;
      document.getElementById("cloud-sign-out").hidden = false;
      document.getElementById("cloud-refresh").hidden = false;
      refreshInbox();
    } catch { if (life === ownerLife) setStatus("เข้าสู่ระบบไม่สำเร็จ ตรวจอีเมลและรหัสผ่าน"); }
  });
  let creating = false;
  create.addEventListener("submit", async event => {
    event.preventDefault(); if (creating || !session || !ownerId) return;
    const name = create.elements.recipient_name.value.trim();
    const message = create.elements.author_message.value.trim();
    if (!name || !message) { setStatus("กรอกชื่อและข้อความก่อนสร้างจดหมาย"); return; }
    creating = true;
    const life = ownerLife; const id = ownerId; const button = create.querySelector('button[type="submit"]');
    button.disabled = true; setStatus("กำลังสร้างจดหมาย…");
    try {
      const db = await getClient();
      const { data, error } = await db.rpc("surprise_create_letter", { recipient_name: name, author_message: message });
      if (error) throw error;
      if (life !== ownerLife || id !== ownerId || !dialog.open || owner.hidden || typeof data !== "string" || !UUID.test(data)) return;
      const url = new URL(location.href); url.search = ""; url.hash = new URLSearchParams({ mode: "cloud", invite: data }).toString();
      document.getElementById("cloud-invite-url").value = url.href;
      document.getElementById("cloud-created").hidden = false;
      setStatus("สร้างจดหมายแล้ว"); create.reset();
      refreshInbox();
    } catch { if (life === ownerLife && id === ownerId) setStatus("สร้างจดหมายไม่สำเร็จ ลองใหม่อีกครั้ง"); }
    finally { creating = false; button.disabled = false; }
  });
  document.getElementById("cloud-copy-invite").addEventListener("click", async () => {
    const input = document.getElementById("cloud-invite-url");
    try { await navigator.clipboard.writeText(input.value); setStatus("คัดลอกลิงก์แล้ว"); }
    catch { input.focus(); input.select(); setStatus("คัดลอกลิงก์จากช่องด้านบน"); }
  });
  document.getElementById("cloud-refresh").addEventListener("click", refreshInbox);
  document.getElementById("cloud-sign-out").addEventListener("click", async () => {
    const db = client;
    clearOwnerData(); owner.hidden = false; setStatus("");
    try {
      if (!db) throw new Error("unavailable");
      const { error } = await db.auth.signOut();
      if (error) throw error;
    } catch { setStatus("ออกจากระบบไม่สำเร็จ"); }
  });
  reply.addEventListener("submit", async event => {
    event.preventDefault();
    const sentInvite = currentInvite;
    if (busy || !UUID.test(sentInvite)) return;
    let pending = submissions.get(sentInvite);
    if (!pending) {
      const message = reply.elements.reply_message.value.trim();
      if (!message) { setStatus("เขียนคำตอบก่อนส่ง"); return; }
      pending = { receipt: crypto.randomUUID(), message, attempted: false, terminal: false };
      submissions.set(sentInvite, pending);
    }
    if (pending.terminal) { setStatus("ลิงก์นี้ไม่ถูกต้องหรือถูกใช้แล้ว"); return; }
    const life = viewLife;
    busy = true; const button = reply.querySelector('button[type="submit"]');
    button.disabled = true; reply.elements.reply_message.readOnly = true; setStatus("กำลังส่งคำตอบ…");
    pending.attempted = true;
    try {
      const db = await getClient();
      const { data, error } = await db.rpc("surprise_reply_to_letter", { invite_id: sentInvite, reply_message: pending.message, submission_id: pending.receipt });
      if (error) {
        if (error.code === "P0002") {
          pending.terminal = true;
          if (life === viewLife && sentInvite === currentInvite) {
            reply.hidden = true;
            setStatus("ลิงก์นี้ไม่ถูกต้องหรือถูกใช้แล้ว");
          }
          return;
        }
        throw error;
      }
      if (typeof data !== "string") throw new Error("invalid response");
      savedNotes.set(sentInvite, data);
      if (life !== viewLife || sentInvite !== currentInvite || !dialog.open) return;
      reply.hidden = true; showSavedNote(data);
    } catch {
      if (life === viewLife && sentInvite === currentInvite) setStatus("ส่งไม่สำเร็จ ลองส่งคำตอบเดิมอีกครั้งได้");
    } finally {
      busy = false; button.disabled = false;
      if (currentInvite === sentInvite && reply.isConnected) reply.elements.reply_message.readOnly = Boolean(submissions.get(sentInvite)?.attempted);
    }
  });
  dialog.addEventListener("cancel", () => { viewLife++; currentInvite = ""; });
  window.SurpriseCloud = { configured, inviteFromHash: getInvite, route, showOwner, showInvite };
})();
