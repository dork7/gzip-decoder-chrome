/**
 * GZip Text Decoder - Content Script
 *
 * Detects base64-encoded gzip data on the page (identified by the H4sI prefix,
 * which is the base64 representation of the fixed gzip magic bytes 0x1f 0x8b 0x08),
 * decompresses it using the browser's native DecompressionStream API, and replaces
 * the raw base64 with the decoded text wrapped in a highlighted <span>.
 */

(function () {
  'use strict';

  const HIGHLIGHT_CLASS = 'gzip-decoded-highlight';

  // H4sI is always the first 4 base64 chars of any valid gzip+deflate stream.
  // Require at least 16 more chars so we don't fire on trivially short coincidences.
  // Also match URL-safe base64 variants (- and _ instead of + and /).
  const GZIP_RE_SOURCE = 'H4sI[A-Za-z0-9+/\\-_]{16,}={0,2}';

  // ─── Decompression ──────────────────────────────────────────────────────────

  async function decompress(raw) {
    // Normalise: strip whitespace, convert URL-safe chars, add any missing padding.
    let b64 = raw.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const rem = b64.length % 4;
    if (rem === 2) b64 += '==';
    else if (rem === 3) b64 += '=';

    const binaryStr = atob(b64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();

    // Write must not block the reader — fire-and-forget the write/close.
    (async () => {
      try {
        await writer.write(bytes);
        await writer.close();
      } catch (_) {
        // Ignore; reader will surface the error.
      }
    })();

    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }

    const total = chunks.reduce((s, c) => s + c.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) { out.set(c, offset); offset += c.length; }

    return new TextDecoder('utf-8').decode(out);
  }

  // ─── Prettify decoded output ─────────────────────────────────────────────────

  function prettify(text) {
    // If the decoded output is valid JSON, pretty-print it.
    try {
      const obj = JSON.parse(text);
      return JSON.stringify(obj, null, 2);
    } catch (_) {
      return text;
    }
  }

  // ─── DOM helpers ─────────────────────────────────────────────────────────────

  function makeHighlight(original, decoded) {
    const span = document.createElement('span');
    span.className = HIGHLIGHT_CLASS;
    span.dataset.original = original;
    span.dataset.collapsed = 'false';

    const badge = document.createElement('span');
    badge.className = 'gzip-badge';
    badge.textContent = 'gzip';

    const toggle = document.createElement('button');
    toggle.className = 'gzip-toggle';
    toggle.textContent = '▲ collapse';
    toggle.title = 'Toggle between decoded and original';

    const copyBtn = document.createElement('button');
    copyBtn.className = 'gzip-copy';
    copyBtn.textContent = '\u2398 C';
    copyBtn.title = 'Copy decoded text to clipboard';

    const content = document.createElement('span');
    content.className = 'gzip-content';
    content.textContent = prettify(decoded);

    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const isCollapsed = span.dataset.collapsed === 'true';
      if (isCollapsed) {
        content.textContent = prettify(decoded);
        content.classList.remove('gzip-original');
        toggle.textContent = '▲ collapse';
        span.dataset.collapsed = 'false';
      } else {
        content.textContent = original;
        content.classList.add('gzip-original');
        toggle.textContent = '▼ expand';
        span.dataset.collapsed = 'true';
      }
    });

    copyBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const textToCopy = span.dataset.collapsed === 'true' ? original : content.textContent;
      try {
        await navigator.clipboard.writeText(textToCopy);
        copyBtn.textContent = '\u2713';
        copyBtn.title = 'Copied!';
        setTimeout(() => {
          copyBtn.textContent = '\u2398 C';
          copyBtn.title = 'Copy decoded text to clipboard';
        }, 1500);
      } catch (_) {
        copyBtn.textContent = '\u2717';
        copyBtn.title = 'Copy failed';
        setTimeout(() => {
          copyBtn.textContent = '\u2398 C';
          copyBtn.title = 'Copy decoded text to clipboard';
        }, 1500);
      }
    });

    span.appendChild(badge);
    span.appendChild(toggle);
    span.appendChild(copyBtn);
    span.appendChild(content);
    return span;
  }

  // ─── Text-node processing ────────────────────────────────────────────────────

  async function processTextNode(node) {
    const text = node.textContent;
    const re = new RegExp(GZIP_RE_SOURCE, 'g');
    const matches = [...text.matchAll(re)];
    if (!matches.length) return 0;

    const frag = document.createDocumentFragment();
    let last = 0;
    let count = 0;

    for (const m of matches) {
      if (m.index > last) {
        frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      }

      try {
        const decoded = await decompress(m[0]);
        frag.appendChild(makeHighlight(m[0], decoded));
        count++;
      } catch (_) {
        // Not valid gzip — leave as-is.
        frag.appendChild(document.createTextNode(m[0]));
      }

      last = m.index + m[0].length;
    }

    if (last < text.length) {
      frag.appendChild(document.createTextNode(text.slice(last)));
    }

    node.replaceWith(frag);
    return count;
  }

  // ─── Page scan ───────────────────────────────────────────────────────────────

  async function scanPage() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const tag = n.parentElement?.tagName?.toUpperCase();
        // Skip script/style content and already-decoded spans.
        if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(tag)) return NodeFilter.FILTER_REJECT;
        if (n.parentElement?.closest('.' + HIGHLIGHT_CLASS)) return NodeFilter.FILTER_REJECT;
        // Quick pre-filter before running the full regex.
        return n.textContent.includes('H4sI') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });

    // Collect first — modifying the DOM while walking breaks the walker.
    const nodes = [];
    let node;
    while ((node = walker.nextNode())) nodes.push(node);

    let total = 0;
    for (const n of nodes) {
      // Node may have been removed from DOM if a parent was already replaced.
      if (n.isConnected) {
        total += await processTextNode(n);
      }
    }
    return total;
  }

  // ─── Restore originals ───────────────────────────────────────────────────────

  function restorePage() {
    document.querySelectorAll('.' + HIGHLIGHT_CLASS).forEach((el) => {
      el.replaceWith(el.dataset.original ?? el.textContent);
    });
  }

  // ─── Auto-scan on load ───────────────────────────────────────────────────────

  // Run immediately when the content script is injected (document_idle, so the
  // DOM is ready). Also watch for dynamic content added later (SPAs, lazy loads).
  let lastCount = 0;

  scanPage().then((n) => { lastCount = n; });

  // MutationObserver to catch dynamically injected content.
  const observer = new MutationObserver(() => {
    // Debounce: wait for the burst of mutations to settle before rescanning.
    clearTimeout(observer._timer);
    observer._timer = setTimeout(() => scanPage().then((n) => { lastCount += n; }), 400);
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // ─── Message bus ─────────────────────────────────────────────────────────────

  // Use chrome namespace — Firefox exposes it as a full compat shim (MV3, v109+).
  const api = chrome;

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.action === 'restore') {
      restorePage();
      lastCount = 0;
      sendResponse({ ok: true });
    }

    if (msg.action === 'getCount') {
      sendResponse({ count: lastCount });
    }
  });
})();
