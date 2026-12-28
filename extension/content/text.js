// שומר עיניים פלוס – סינון טקסט בדף (D29).
// סורק טקסט שנוסף לדף (לפני שהוא מוצג, בתוך MutationObserver), ואם הוא עומד בכללים –
// מסתיר את כל הכתבה/הכרטיס ומציג במקומו הודעה, עם כפתור "דווח על חסימה שגויה".
// שימו לב: בניגוד לתמונות, כאן "מציגים עד שנמצא" (אי אפשר להסתיר את כל הטקסט באינטרנט).
// כל ההחלטות (כולל "שוחרר בגלל חריג/סגנון תורני") נרשמות ביומן מקומי לייצוא (D30).
(() => {
  'use strict';
  if (globalThis.__shomerTextLoaded || !globalThis.__shomerText) return;
  globalThis.__shomerTextLoaded = true;
  const T = globalThis.__shomerText;

  const HIDDEN = 'data-shomer-text-hidden';
  const PH = 'data-shomer-text-ph';
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'TEMPLATE', 'SVG', 'CODE', 'PRE']);
  // A hard reading boundary is not whitespace: a multiword filter must not
  // match across unrelated blocks. Inline formatting does not invent spaces.
  const BLOCK_TAGS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DETAILS', 'DIV', 'DL', 'DT',
    'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR',
    'LI', 'MAIN', 'NAV', 'OL', 'P', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL']);
  const TEXT_BREAK = '\u001f';
  // מטמונים (D71): תקפים עד שהדף משתנה. הצופה מאפס אותם לפני כל סריקה שאחרי שינוי.
  let boundaryCache = new WeakMap();
  let checkedFlows = new WeakSet();
  let joinedCache = new WeakMap();
  let spacedCache = new WeakMap();
  function resetCaches() {
    boundaryCache = new WeakMap();
    checkedFlows = new WeakSet();
    joinedCache = new WeakMap();
    spacedCache = new WeakMap();
  }

  let compiled = T.compile(T.DEFAULTS);
  const host = location.hostname;
  let debugMode = true;
  let paused = false;

  // ---------------------------------------------------------------- איתור "הכתבה" סביב הטקסט
  const CARD = 'li,[class*="card" i],[class*="item" i],[class*="teaser" i],[class*="story" i],[class*="post" i],[class*="article" i]';
  function containerFor(el) {
    const art = el.closest('article,[role="article"],[itemtype*="Article"]');
    if (art) return art;
    // כותרת ראשית של הדף ← כל התוכן הראשי
    if (el.closest('h1')) {
      const main = el.closest('main,[role="main"]') || document.querySelector('main,[role="main"]');
      if (main) return main;
    }
    let best = el.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,td,dd,figcaption') || el;
    for (let n = best, i = 0; n && n !== document.body && n !== document.documentElement && i < 8; n = n.parentElement, i++) {
      if (textLenOver(n, 4000)) break;
      best = n;
      if (n !== el && n.matches(CARD)) return n;
    }
    return best;
  }

  // האם יש באלמנט יותר מ-limit תווי טקסט? עוצר מוקדם (textContent של אב גדול עולה מאות אלפי תווים בכל קריאה)
  function textLenOver(el, limit) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let len = 0, n;
    while ((n = w.nextNode())) { len += n.nodeValue.length; if (len > limit) return true; }
    return false;
  }

  function isBoundary(el) {
    if (el.tagName === 'BR' || el.tagName === 'HR') return true;
    if (boundaryCache.has(el)) return boundaryCache.get(el);
    let boundary = BLOCK_TAGS.has(el.tagName);
    // Respect styled blocks and inline formatting; do not rely on tag names alone.
    // Cached until the DOM changes (resetCaches).
    try {
      const display = getComputedStyle(el).display;
      if (display && display !== 'none') {
        boundary = display !== 'inline' && display !== 'contents' && !display.startsWith('ruby');
      }
    } catch (_) { /* semantic fallback for unusual/detached nodes */ }
    boundaryCache.set(el, boundary);
    return boundary;
  }

  // Join the actual inline text (e.g. <b>תפ</b>וח) without inserting spaces.
  // Break at structural or styled block boundaries, including <br> and skipped
  // subtrees. Keep the same character cap as the previous implementation.
  function textOf(el, max = 6000) {
    if (max !== 6000) return joinText(el, max);
    let t = joinedCache.get(el);
    if (t === undefined) joinedCache.set(el, t = joinText(el, max));
    return t;
  }
  function joinText(el, max) {
    let out = '';
    const add = (part) => { out += part.slice(0, Math.max(0, max - out.length)); };
    const gap = () => { if (out && !out.endsWith(TEXT_BREAK)) add(TEXT_BREAK); };
    const stack = [{ node: el, exit: false, root: true }];
    while (stack.length && out.length < max) {
      const { node, exit, root } = stack.pop();
      if (exit) { gap(); continue; }
      if (node.nodeType === 3) { add(node.nodeValue || ''); continue; }
      if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) continue;
      if (node.nodeType === 1 && SKIP_TAGS.has(node.tagName)) { gap(); continue; }
      const boundary = !root && node.nodeType === 1 && isBoundary(node);
      if (boundary) { gap(); stack.push({ node, exit: true, root: false }); }
      for (let i = node.childNodes.length - 1; i >= 0; i--) {
        stack.push({ node: node.childNodes[i], exit: false, root: false });
      }
    }
    return out.replace(/\s+/gu, ' ').slice(0, max);
  }

  // אותו טקסט עם רווח בין כל החלקים: רכיבים צמודים שהרווח ביניהם נוצר רק בעיצוב
  // ("באונס"+"משה כהן") לא יידבקו למילה אחת. חוסמים אם אחת משתי הצורות נתפסת (D71).
  function spacedTextOf(el) {
    let t = spacedCache.get(el);
    if (t === undefined) spacedCache.set(el, t = spaceText(el, 6000));
    return t;
  }
  function spaceText(el, max) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let out = '', n;
    while ((n = w.nextNode()) && out.length < max) {
      const p = n.parentElement;
      if (p && SKIP_TAGS.has(p.tagName)) continue;
      out += n.nodeValue + ' ';
    }
    return out.replace(/\s+/g, ' ').slice(0, max);
  }

  // Check the nearest reading flow once per DOM change when a single text node
  // doesn't match. Never scan the entire body merely to join short fragments.
  function flowFor(el) {
    let current = el;
    while (current && current !== document.body && current !== document.documentElement) {
      const parent = current.parentElement;
      if (isBoundary(current) || !parent || parent === document.body || parent === document.documentElement) return current;
      current = parent;
    }
    return null;
  }

  // ---------------------------------------------------------------- ההודעה במקום הכתבה
  function placeholder(d, container, r) {
    const ph = document.createElement('div');
    ph.setAttribute(PH, '');
    const h = Math.min(Math.max(r.height || 0, 48), 240);
    const w = r.width > 40 ? `width:${Math.round(r.width)}px;max-width:100%;` : '';
    ph.style.cssText = `display:block;box-sizing:border-box;${w}min-height:${Math.round(h)}px;margin:4px 0;`;
    const root = ph.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .box{box-sizing:border-box;height:100%;min-height:inherit;display:flex;flex-direction:column;align-items:center;justify-content:center;
          gap:4px;padding:10px;background:#f4f5f7;border:1px solid #e3e6ea;border-radius:6px;color:#6b7280;
          font:13px/1.4 system-ui,"Segoe UI",Arial,sans-serif;direction:rtl;text-align:center}
        b{color:#4b5563} .cat{color:#b42318;font-size:12px}
        button{font:inherit;font-size:12px;color:#6b7280;background:none;border:1px solid #d0d5dd;border-radius:4px;padding:2px 8px;cursor:pointer}
        button[disabled]{cursor:default;opacity:.7}
      </style>
      <div class="box">
        <div>🚫 <b>התוכן הוסתר</b> · שומר עיניים פלוס</div>
        ${debugMode && d.cat ? `<div class="cat">נושא: ${d.cat}</div>` : ''}
        <button type="button">דווח על חסימה שגויה</button>
      </div>`;
    const btn = root.querySelector('button');
    btn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      report(d, container);
      btn.textContent = 'דווח ✓ (ממתין לבדיקה בהגדרות)';
      btn.disabled = true;
    });
    // לחיצה על ההודעה לא תפעיל קישור של הכרטיס (בשלב ה-bubble, אחרי שהכפתור כבר קיבל את הלחיצה)
    ph.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
    return ph;
  }

  function report(d, container) {
    const item = {
      t: Date.now(), url: location.href.slice(0, 300), host, group: d.group, cat: d.cat || '', term: d.term || '',
      torah: d.torah || 0, snippet: textOf(container, 400).replaceAll(TEXT_BREAK, ' ').trim(), status: 'pending'
    };
    try {
      chrome.storage.local.get({ textReports: [] }).then((v) => {
        chrome.storage.local.set({ textReports: (v.textReports || []).concat([item]).slice(-500) });
      }, () => {});
    } catch (_) { /* ignore */ }
  }

  // הגנה מלולאה: אתרים (React וכו') שבונים מחדש רכיב שהוספנו לידו הודעה, שוב ושוב.
  // אחרי 3 פעמים לאותו טקסט, או אחרי 300 הודעות בדף – מסתירים בלי להוסיף הודעה (רק התכונה; עדיין מוסתר).
  const hideCounts = new Map();
  let placeholders = 0;
  // קודם אוספים, ואז מודדים את כולם יחד ורק אחר כך משנים את הדף: מדידה אחרי כל שינוי מכריחה את הדפדפן
  // לחשב מחדש את כל הפריסה (בדף גדול: מאות פעמים ← קיפאון)
  let toHide = [];
  let toHideSet = new Set();
  function hide(container, d, text) {
    if (container.hasAttribute(HIDDEN) || toHideSet.has(container)) return;
    toHideSet.add(container);
    toHide.push({ container, d, text });
  }
  function flushHides() {
    const list = toHide; toHide = []; toHideSet = new Set();
    const rects = list.map((x) => x.container.getBoundingClientRect());   // קריאות בלבד ← חישוב פריסה אחד
    list.forEach(({ container, d, text }, i) => {
      if (container.hasAttribute(HIDDEN)) return;
      const key = (text || '').slice(0, 200);
      const n = (hideCounts.get(key) || 0) + 1;
      if (hideCounts.size < 5000) hideCounts.set(key, n);
      if (n <= 3 && placeholders < 300 && container.parentNode) {
        container.parentNode.insertBefore(placeholder(d, container, rects[i]), container);
        placeholders++;
      }
      container.setAttribute(HIDDEN, '');
    });
  }

  // ---------------------------------------------------------------- סריקה
  function inOurUi(n) {
    const el = n.nodeType === 1 ? n : n.parentElement;
    return !el || !!el.closest(`[${PH}],[${HIDDEN}]`);
  }

  // מכולה שכבר נבדקה עם אותו טקסט – לא בודקים שוב (בכתבה יש עשרות צמתי טקסט עם אותה מכולה)
  let decided = new WeakMap();   // מתאפס כשההגדרות משתנות

  function checkTextNode(tn) {
    const p = tn.parentElement;
    if (!p || SKIP_TAGS.has(p.tagName) || inOurUi(tn)) return;
    const txt = tn.nodeValue;
    if (!txt || !txt.trim()) return;
    let from = p;
    if (txt.length < 3 || !compiled.any.test(txt)) {
      const flow = flowFor(p);
      if (!flow || checkedFlows.has(flow)) return;
      checkedFlows.add(flow);
      if (!compiled.any.test(textOf(flow))) return;
      from = flow;
    }
    const container = containerFor(from);
    const text = textOf(container);
    const seen = decided.get(container) === text;
    let d = { action: 'none' };
    if (!seen) {
      decided.set(container, text);
      d = T.decide(text, host, compiled);
      if (d.action !== 'hide') d = T.decide(spacedTextOf(container), host, compiled);
    }
    // כתבה ארוכה מהמכסה של textOf: בודקים את הפסקה עצמה, ופתיחת הכתבה מצטרפת רק לציון "סגנון תורני" (D71).
    // לא סורקים את כל הכתבה יחד: מראי מקומות רחוקים היו משחררים כתבת חדשות.
    if (d.action !== 'hide' && text.length >= 5900) {
      const flow = flowFor(p) || p;
      const part = textOf(flow);
      if (flow !== container && decided.get(flow) !== part) {
        decided.set(flow, part);
        for (const t of [part, spacedTextOf(flow)]) {
          if (T.decide(t, host, compiled).action !== 'hide') continue;
          d = T.decide(t + ' . ' + text, host, compiled);
          if (d.action === 'hide') break;
        }
      }
    }
    if (d.action === 'none') return;
    if (d.action === 'hide') hide(container, d, text);
  }

  // תור עם תקציב זמן: לא חוסמים את הדף. עד ~20 מ"ש ברצף, והשאר בהמשך (בלי לקפוא בדפים גדולים)
  let queue = [];
  let qTimer = null;
  const BUDGET_MS = 20;
  function enqueue(node) { queue.push(node); }
  function drain() {
    qTimer = null;
    const t0 = performance.now();
    while (queue.length) {
      const root = queue.shift();
      if (!root || !root.isConnected) continue;
      if (root.nodeType === 3) checkTextNode(root);
      else if (root.nodeType === 1 || root.nodeType === 9 || root.nodeType === 11) {
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode())) {
          checkTextNode(n);
          if (performance.now() - t0 > BUDGET_MS) {
            // ממשיכים מהצומת הבא בפעם הבאה: מכניסים את שאר הצמתים של העץ הזה לראש התור
            const rest = [];
            while ((n = w.nextNode())) rest.push(n);
            queue = rest.concat(queue);
            break;
          }
        }
      }
      if (performance.now() - t0 > BUDGET_MS) break;
    }
    if (toHide.length) flushHides();
    if (queue.length && !qTimer) qTimer = setTimeout(drain, 0);
  }
  function scan(root) {
    resetCaches();
    if (paused || !root) return;
    enqueue(root);
    drain();
  }

  const observer = new MutationObserver((muts) => {
    resetCaches();
    for (const m of muts) {
      if (m.type === 'characterData') enqueue(m.target);
      else {
        for (const n of m.addedNodes) enqueue(n);
        if (m.removedNodes.length && m.target.nodeType === 1 && !inOurUi(m.target)) {
          const flow = flowFor(m.target);
          if (flow) enqueue(flow);
        }
      }
    }
    drain();
  });

  function start() {
    if (T.siteGroup(host, compiled.sites) === 'torah') {
      // אתר לימוד: לא מסננים בכלל (אבל כן רושמים ביומן שהאתר פטור – פעם אחת)
      return;
    }
    observer.observe(document, { subtree: true, childList: true, characterData: true });
    scan(document.documentElement);
  }

  function applySettings(settings) {
    compiled = T.compile(settings || T.DEFAULTS);
    decided = new WeakMap();
    scan(document.documentElement);
  }

  try {
    chrome.storage.local.get({ textFilter: null, debug: true }).then((v) => {
      debugMode = v.debug !== false;
      applySettings(v.textFilter);
    }, () => {});
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch.debug) debugMode = ch.debug.newValue !== false;
      if (ch.textFilter) applySettings(ch.textFilter.newValue);
    });
  } catch (_) { /* ignore */ }

  globalThis.__shomerNetworkPolicy?.((policy) => {
    // D61: בהמתנה לאישור נטפרי טרי ממשיכים לסנן טקסט.
    const next = policy.paused && !policy.held;
    if (paused === next) return;
    paused = next;
    if (paused) {
      observer.disconnect();
      clearTimeout(qTimer);
      qTimer = null;
      queue = [];
      for (const element of document.querySelectorAll(`[${HIDDEN}]`)) element.removeAttribute(HIDDEN);
      for (const element of document.querySelectorAll(`[${PH}]`)) element.remove();
      return;
    }
    decided = new WeakMap();
    hideCounts.clear();
    placeholders = 0;
    start();
  });

  start();
  document.addEventListener('DOMContentLoaded', () => {
    if (T.siteGroup(host, compiled.sites) !== 'torah') scan(document.body);
  }, { once: true });
})();
