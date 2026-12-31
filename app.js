(() => {
  "use strict";

  function init() {
    const byId = (id) => document.getElementById(id);
    const yearDisplay = byId("year-display");
    const countdown = byId("countdown");
    const units = ["days", "hours", "minutes", "seconds"].map(byId);
    const celebration = byId("celebration");
    const greetingYear = byId("greeting-year");
    const replay = byId("replay-fireworks");
    const canvas = byId("fireworks");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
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

      const sparks = [
        [0.24, 0.34, 0], [0.71, 0.29, 150], [0.49, 0.49, 300], [0.78, 0.57, 450],
      ].flatMap(([x, y, delay], burst) => Array.from({ length: 24 }, (_, i) => {
        const angle = (i / 24 + Math.random() / 48) * Math.PI * 2;
        const speed = (0.07 + Math.random() * 0.1) * Math.min(width, height);
        return {
          x: x * width, y: y * height, delay,
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          color: colors[(burst + i % 3) % colors.length],
        };
      }));
      const start = performance.now();

      function draw(now) {
        frame = null;
        const elapsed = now - start;
        if (elapsed >= 1550) {
          stopFireworks();
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        for (const spark of sparks) {
          const t = (elapsed - spark.delay) / 1000;
          if (t < 0 || t >= 1.1) continue;
          const tail = Math.max(0, t - 0.075);
          ctx.globalAlpha = 1 - t / 1.1;
          ctx.strokeStyle = spark.color;
          ctx.beginPath();
          ctx.moveTo(spark.x + spark.vx * tail, spark.y + spark.vy * tail + 45 * tail ** 2);
          ctx.lineTo(spark.x + spark.vx * t, spark.y + spark.vy * t + 45 * t ** 2);
          ctx.stroke();
        }
        frame = requestAnimationFrame(draw);
      }
      frame = requestAnimationFrame(draw);
    }

    function isNewYear(date) {
      return date.getMonth() === 0 && date.getDate() === 1;
    }

    function setText(element, text) {
      if (element.textContent !== text) element.textContent = text;
    }

    function update() {
      clearTimeout(timer);
      const timestamp = Date.now();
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
      if (isNewYear(new Date(Date.now()))) startFireworks();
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
