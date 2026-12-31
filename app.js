(() => {
  "use strict";

  function initLetter() {
    const letter = document.getElementById("letter");
    if (typeof letter.showModal !== "function") return;
    const open = document.getElementById("open-letter");
    const form = document.getElementById("letter-form");
    const share = document.getElementById("letter-share");
    const link = document.getElementById("letter-url");
    const status = document.getElementById("copy-status");
    const fields = [form.elements.to, form.elements.wish, form.elements.reply];
    const title = document.getElementById("letter-title");
    const body = document.getElementById("letter-message");
    const replyBody = document.getElementById("letter-reply");
    const composeSummary = document.querySelector("#letter-compose summary");
    const reading = document.getElementById("letter-reading");
    const prompt = document.getElementById("reply-first-prompt");
    const partnerForm = document.getElementById("partner-form");
    const partnerReply = document.getElementById("partner-reply");
    const returnShare = document.getElementById("return-share");
    const returnUrl = document.getElementById("return-url");
    const reveal = document.getElementById("reveal-letter");
    const legacyReply = document.getElementById("legacy-reply-field");
    const returnStatus = document.getElementById("return-status");
    const localNote = document.getElementById("letter-local-note");
    const compose = document.getElementById("letter-compose");
    const defaultTitle = title.textContent;
    const defaultMessage = body.textContent;
    let state = "new";
    let sealedName = "";
    let sealedMessage = "";
    let generatedReply = "";

    function resetPartner() {
      partnerReply.value = "";
      partnerReply.setCustomValidity("");
      partnerForm.hidden = true;
      returnShare.hidden = true;
      returnUrl.value = "";
      returnStatus.textContent = "";
      reveal.hidden = true;
      generatedReply = "";
    }

    function renderLetter() {
      const params = new URLSearchParams(location.hash.slice(1));
      const values = fields.map(field => (params.get(field.name) || "").trim().slice(0, field.maxLength));
      const validLetter = Boolean(values[0] && values[1]);
      const validReply = Boolean(values[0] && values[2]);
      state = params.get("mode") === "reply-first" && validLetter ? "sealed" :
        (params.get("mode") === "reply" && validReply ? "return" : (validLetter ? "legacy" : "new"));
      const [name, message, reply] = values;
      sealedName = state === "sealed" ? name : "";
      sealedMessage = state === "sealed" ? message : "";
      title.textContent = state === "return" ? `คำตอบจาก ${name}` :
        (state === "sealed" ? `ถึง ${name} · เขียนก่อนเปิดจดหมาย` : (state === "legacy" ? `ถึง ${name}` : defaultTitle));
      body.textContent = state === "sealed" || state === "return" ? "" : (state === "legacy" ? message : defaultMessage);
      replyBody.textContent = state === "sealed" ? "" : (state === "return" ? reply : (state === "legacy" ? (reply || "ยังไม่มีข้อความตอบกลับ") : "ยังไม่มีข้อความตอบกลับ"));
      fields.forEach((field, index) => {
        field.setCustomValidity("");
        field.value = state === "legacy" ? values[index] : "";
      });
      composeSummary.textContent = state === "legacy" ? "เขียนตอบกลับ" : "เขียนจดหมายส่งให้คนพิเศษ";
      const filePage = location.protocol === "file:";
      compose.hidden = filePage || (state !== "new" && state !== "legacy");
      legacyReply.hidden = state !== "legacy";
      share.hidden = true;
      link.value = "";
      status.textContent = "";
      prompt.hidden = state !== "sealed";
      reading.hidden = state === "sealed";
      reading.querySelector("#letter-from-label").parentElement.hidden = state === "return";
      resetPartner();
      partnerForm.hidden = state !== "sealed" || filePage;
      localNote.hidden = !filePage;
      if (letter.open && !partnerForm.hidden) partnerReply.focus();
    }

    window.addEventListener("hashchange", renderLetter);
    renderLetter();
    open.addEventListener("click", () => {
      if (!window.SurpriseCloud?.route(true)) letter.showModal();
    });
    open.hidden = false;
    form.addEventListener("input", event => {
      event.target.setCustomValidity("");
      share.hidden = true;
      status.textContent = "";
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      for (const field of fields.slice(0, 2)) {
        if (!field.value.trim()) {
          field.setCustomValidity("กรุณาพิมพ์ข้อความก่อนสร้างลิงก์");
          field.reportValidity();
          return;
        }
      }
      const url = new URL(location.href);
      url.search = "";
      const pairs = fields.slice(0, 2).map(field => [field.name, field.value.trim()]);
      if (state !== "legacy") pairs.push(["mode", "reply-first"]);
      else if (fields[2].value.trim()) pairs.push(["reply", fields[2].value.trim()]);
      url.hash = new URLSearchParams(pairs);
      link.value = url.href;
      share.hidden = false;
      link.focus();
      link.select();
    });
    document.getElementById("copy-letter").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(link.value);
        status.textContent = "คัดลอกลิงก์แล้ว ส่งให้คนสำคัญทางแชต";
      } catch {
        link.focus();
        link.select();
        status.textContent = "คัดลอกลิงก์จากช่องด้านบน แล้วส่งให้คนสำคัญทางแชต";
      }
    });
    partnerForm.addEventListener("input", () => {
      partnerReply.setCustomValidity("");
      generatedReply = "";
      returnShare.hidden = true;
      reveal.hidden = true;
      returnUrl.value = "";
      returnStatus.textContent = "";
    });
    partnerForm.addEventListener("submit", event => {
      event.preventDefault();
      const value = partnerReply.value.trim();
      if (!value) {
        partnerReply.setCustomValidity("กรุณาเขียนคำตอบก่อนสร้างลิงก์");
        partnerReply.reportValidity();
        return;
      }
      if (location.protocol === "file:" || state !== "sealed") return;
      generatedReply = value;
      const params = new URLSearchParams({ mode: "reply", to: sealedName, reply: value });
      const url = new URL(location.href);
      url.search = "";
      url.hash = params;
      returnUrl.value = url.href;
      returnShare.hidden = false;
      reveal.hidden = false;
      returnUrl.focus();
      returnUrl.select();
    });
    document.getElementById("copy-return").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(returnUrl.value);
        returnStatus.textContent = "คัดลอกลิงก์แล้ว ส่งกลับทางแชตด้วยตัวเอง";
      } catch {
        returnUrl.focus();
        returnUrl.select();
        returnStatus.textContent = "คัดลอกลิงก์จากช่องด้านบน แล้วส่งกลับทางแชตด้วยตัวเอง";
      }
    });
    reveal.addEventListener("click", () => {
      if (!generatedReply || generatedReply !== partnerReply.value.trim()) return;
      body.textContent = sealedMessage;
      replyBody.textContent = generatedReply;
      reading.hidden = false;
      title.textContent = `ถึง ${sealedName}`;
      partnerForm.hidden = true;
      prompt.hidden = true;
      returnShare.hidden = true;
      title.tabIndex = -1;
      title.focus();
    });
  }

  function init() {
    initLetter();
    const byId = (id) => document.getElementById(id);
    const yearDisplay = byId("year-display");
    const countdown = byId("countdown");
    const units = ["days", "hours", "minutes", "seconds"].map(byId);
    const celebration = byId("celebration");
    const greetingYear = byId("greeting-year");
    const replay = byId("replay-fireworks");
    const canvas = byId("fireworks");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    const preview = new URLSearchParams(location.search).get("preview") === "midnight" &&
      (location.protocol === "file:" || localHost);
    const previewStart = performance.now();
    const previewTimestamp = new Date(new Date().getFullYear() + 1, 0, 1).getTime() - 5000;
    const colors = ["#ff6fae", "#ffd166", "#67e8f9", "#c4a7ff", "#a7f3a0"];
    let timer;
    let frame = null;
    let autoYear;

    function stopFireworks() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      canvas.hidden = true;
    }

    function startFireworks() {
      stopFireworks();
      if (motion.matches || document.hidden) return;
      const width = window.innerWidth;
      const height = window.innerHeight;
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
      const dpr = window.devicePixelRatio;
      const scale = Math.min(Number.isFinite(dpr) && dpr > 0 ? dpr : 1, 2, 2048 / width, 2048 / height);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      canvas.width = Math.max(1, Math.floor(width * scale));
      canvas.height = Math.max(1, Math.floor(height * scale));
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      canvas.hidden = false;

      const unit = Math.min(width, height);
      const mobile = width < 700;
      const bursts = [
        [0.18, 0.38, 0, 1.15, 0], [0.78, 0.34, 120, 1.2, 1],
        [0.48, 0.25, 620, 1.05, 2], [0.30, 0.52, 1380, 1.1, 3],
        [0.73, 0.50, 1880, 1.25, 4], [0.51, 0.35, 2680, 1.35, 0],
        [0.12, 0.32, 3540, 1.55, 1], [0.88, 0.30, 3660, 1.5, 2],
        [0.34, 0.40, 4620, 1.25, 3], [0.67, 0.39, 4800, 1.3, 4],
        [0.50, 0.32, 5880, 1.8, 0], [0.04, 0.30, 6020, 1.85, 1],
        [0.96, 0.28, 6080, 1.8, 2], [0.23, 0.53, 6300, 1.25, 3], [0.78, 0.52, 6360, 1.3, 4],
      ];
      const sparks = [];
      const count = mobile ? 44 : 72;
      bursts.forEach(([bx, by, delay, size, color], burstIndex) => {
        const heart = burstIndex === 10;
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * Math.PI * 2 + Math.random() * 0.025;
          let dx = Math.cos(angle);
          let dy = Math.sin(angle);
          if (heart) {
            const a = (i / count) * Math.PI * 2;
            dx = 16 * Math.sin(a) ** 3 / 18;
            dy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 18;
          }
          const speed = unit * (heart ? 0.20 : 0.12 + Math.random() * 0.12) * size;
          sparks.push({ x: bx * width, y: by * height, delay, vx: dx * speed, vy: dy * speed,
            color: heart ? (i % 2 ? "#ff6fae" : "#ffd166") : colors[(color + (i % 4 === 0 ? 1 : 0)) % colors.length],
            life: heart ? 2.05 : 1.65 + Math.random() * 0.45, weight: heart ? 1.05 : 1 });
        }
      });
      const rockets = bursts.map(([bx, by, delay, size, color], index) => ({
        x: bx * width, y: by * height, launch: Math.max(0, delay - 560), delay,
        color: colors[color], bend: (index % 2 ? 1 : -1) * unit * 0.045,
      }));
      const start = performance.now();
      const duration = 7800;
      function draw(now) {
        frame = null;
        const elapsed = now - start;
        if (elapsed >= duration) { stopFireworks(); return; }
        ctx.clearRect(0, 0, width, height);
        ctx.lineCap = "round";
        for (const rocket of rockets) {
          if (rocket.delay === 0) continue;
          const progress = (elapsed - rocket.launch) / (rocket.delay - rocket.launch);
          if (progress < 0 || progress >= 1) continue;
          const eased = progress * progress;
          const x = rocket.x + rocket.bend * (1 - progress) * (1 - progress);
          const y = height + (rocket.y - height) * eased;
          const tailProgress = Math.max(0, progress - 0.11);
          const tailX = rocket.x + rocket.bend * (1 - tailProgress) ** 2;
          const tailY = height + (rocket.y - height) * tailProgress ** 2;
          ctx.globalAlpha = 0.85 * (1 - progress * 0.35);
          ctx.strokeStyle = rocket.color; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.moveTo(tailX, tailY); ctx.quadraticCurveTo(x + rocket.bend * 0.08, y + 12, x, y); ctx.stroke();
          ctx.fillStyle = "#fff8dc"; ctx.beginPath(); ctx.arc(x, y, 2.1, 0, Math.PI * 2); ctx.fill();
        }
        for (const spark of sparks) {
          const age = (elapsed - spark.delay) / 1000;
          if (age < 0 || age >= spark.life) continue;
          const endFade = Math.max(0, Math.min(1, (duration - elapsed) / 450));
          const fade = Math.min(1, (spark.life - age) * 1.6) * Math.min(1, age * 5) * endFade;
          const tail = Math.max(0, age - (0.12 + (spark.weight > 1 ? 0.12 : 0.06)));
          const gravity = 34;
          const x = spark.x + spark.vx * age;
          const y = spark.y + spark.vy * age + gravity * age * age;
          const tx = spark.x + spark.vx * tail;
          const ty = spark.y + spark.vy * tail + gravity * tail * tail;
          ctx.globalAlpha = fade * 0.22;
          ctx.strokeStyle = spark.color;
          ctx.lineWidth = 6 + spark.weight * 2;
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
          ctx.globalAlpha = fade;
          ctx.lineWidth = 1.8 + spark.weight * 1.5;
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
          if ((Math.floor(spark.x + spark.y) % 3) === 0) {
            const glitterAge = Math.max(0, age - 0.22);
            const glitterX = spark.x + spark.vx * glitterAge;
            const glitterY = spark.y + spark.vy * glitterAge + gravity * glitterAge * glitterAge;
            ctx.globalAlpha = fade * 0.72;
            ctx.fillStyle = "#fff4cf";
            ctx.beginPath(); ctx.arc(glitterX, glitterY, 1.05, 0, Math.PI * 2); ctx.fill();
          }
          if (spark.weight > 1 || (spark.delay === 0 && age < 0.12)) {
            ctx.fillStyle = "#fff8dc"; ctx.globalAlpha = fade * 0.9;
            ctx.beginPath(); ctx.arc(x, y, 1.6 + spark.weight, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
        frame = requestAnimationFrame(draw);
      }
      draw(start);
    }

    function isNewYear(date) {
      return date.getMonth() === 0 && date.getDate() === 1;
    }

    function setText(element, text) {
      if (element.textContent !== text) element.textContent = text;
    }

    function currentTimestamp() {
      return preview ? previewTimestamp + performance.now() - previewStart : Date.now();
    }

    function update() {
      clearTimeout(timer);
      const timestamp = currentTimestamp();
      const now = new Date(timestamp);
      const year = now.getFullYear();
      const celebrating = isNewYear(now);
      document.body.classList.toggle("is-celebrating", celebrating);
      countdown.hidden = celebrating;
      celebration.hidden = !celebrating;
      replay.hidden = !celebrating || motion.matches;
      setText(yearDisplay, String(celebrating ? year : year + 1));
      if (celebrating) {
        setText(greetingYear, String(year));
        if (!document.hidden && autoYear !== year) {
          autoYear = year;
          startFireworks();
        }
      } else {
        const remaining = Math.ceil((new Date(year + 1, 0, 1).getTime() - timestamp) / 1000);
        [Math.floor(remaining / 86400), Math.floor(remaining / 3600) % 24,
          Math.floor(remaining / 60) % 60, remaining % 60]
          .forEach((value, i) => setText(units[i], String(value).padStart(2, "0")));
      }
      if (!celebrating || motion.matches || document.hidden) stopFireworks();
      if (!document.hidden) timer = setTimeout(update, 1000 - now.getMilliseconds());
    }
    replay.addEventListener("click", () => {
      if (isNewYear(new Date(currentTimestamp()))) startFireworks();
    });
    document.addEventListener("visibilitychange", update);
    motion.addEventListener("change", update);
    update();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
