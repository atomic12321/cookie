<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Cookie Autoclicker</title>
</head>
<body>
<script>
(() => {
  const targetLabel = 'AutoClicker';
  let running = false;
  let intervalId = null;
  let intervalMs = 100;

  const readSetting = (key, fallback) => {
    try { const value = localStorage.getItem(key); return value === null ? fallback : value; }
    catch (_) { return fallback; }
  };

  intervalMs = Math.max(25, Number(readSetting('cookieAutoClickMs', '100')) || 100);
  running = readSetting('cookieAutoClickEnabled', 'false') === 'true';

  function clickCookie() {
    const cookie = document.getElementById('bigCookie');
    if (!cookie) return;
    if (typeof cookie.click === 'function') cookie.click();
  }

  function start() {
    if (intervalId) clearInterval(intervalId);
    intervalId = setInterval(clickCookie, intervalMs);
  }

  function stop() {
    if (intervalId) clearInterval(intervalId);
    intervalId = null;
  }

  function persist() {
    try {
      localStorage.setItem('cookieAutoClickEnabled', String(running));
      localStorage.setItem('cookieAutoClickMs', String(intervalMs));
    } catch (_) {}
  }

  function installPanel() {
    if (document.getElementById(targetLabel)) return;

    const panel = document.createElement('div');
    panel.id = targetLabel;
    panel.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;background:rgba(20,20,20,.96);color:#fff;border:1px solid #777;border-radius:8px;padding:8px 10px;font:12px Arial,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.5);';

    panel.innerHTML = `
      <label style="display:flex;gap:7px;align-items:center;cursor:pointer">
        <input id="cookieAutoClickToggle" type="checkbox" ${running ? 'checked' : ''}>
        <strong>Cookie autoclicker</strong>
      </label>
      <div style="display:flex;gap:7px;align-items:center;margin-top:7px">
        <label for="cookieAutoClickRate">Rate</label>
        <select id="cookieAutoClickRate" style="font:12px Arial,sans-serif">
          <option value="25">40/sec</option>
          <option value="50">20/sec</option>
          <option value="100">10/sec</option>
          <option value="250">4/sec</option>
          <option value="500">2/sec</option>
        </select>
      </div>`;

    document.body.appendChild(panel);

    const toggle = panel.querySelector('#cookieAutoClickToggle');
    const rate = panel.querySelector('#cookieAutoClickRate');

    rate.value = String(intervalMs);

    toggle.addEventListener('change', () => {
      running = toggle.checked;
      running ? start() : stop();
      persist();
    });

    rate.addEventListener('change', () => {
      intervalMs = Math.max(25, Number(rate.value) || 100);
      persist();
      if (running) start();
    });

    if (running) start();
  }

  if (document.readyState === 'complete') installPanel();
  else window.addEventListener('load', installPanel, { once: true });
})();
</script>
</body>
</html>
