# GZip Text Decoder

A browser extension that finds base64-encoded gzip data on web pages, decodes it inline, and highlights the result.

## What it does

When you visit a page containing base64-encoded gzip strings (identifiable by the `H4sI` prefix), this extension:

1. Detects all gzip-encoded segments in the page text
2. Decompresses them using the browser's native `DecompressionStream` API
3. Replaces the raw base64 with the decoded text in a highlighted inline card
4. JSON payloads are automatically pretty-printed
5. Each card includes a toggle to switch between decoded and original text
6. Watches for dynamically loaded content (SPAs, lazy loads) and re-scans automatically

## Installation

### Chrome / Chromium

1. Open `chrome://extensions` in your browser
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** and select this directory

### Firefox

1. Open `about:debugging` in your browser
2. Click **This Firefox** > **Load Temporary Add-on**
3. Select the `manifest.json` file in this directory

## Usage

Once installed, the extension runs automatically on every page. No action is needed — gzipped text on the page is decoded and highlighted in real time.

To undo all decodings and restore the original text, open the extension popup and click **Restore Original Text**.

## Development

This is a [Manifest V3](https://developer.chrome.com/docs/extensions/develop) extension compatible with both Chrome and Firefox (v113+).

```
.
├── manifest.json      # Extension manifest
├── popup.html         # Extension popup UI
├── popup.js           # Popup logic (message bus, restore)
├── content.js         # Page content script (scanner + decoder)
├── styles.css         # Styles injected into the page
└── test-page.html     # Local test page with sample payloads
```

Run `test-page.html` in a browser to verify the extension is working correctly.

## How it works

- **Detection**: Scans all text nodes for the regex `H4sI[A-Za-z0-9+/\-_]{16,}={0,2}`, which matches base64-encoded gzip data (all gzip+deflate streams start with bytes `0x1f 0x8b 0x08`, encoding to `H4sI`)
- **Decoding**: Converts base64 to bytes, then decompresses via `DecompressionStream('gzip')` — no external libraries needed
- **DOM scanning**: Uses `TreeWalker` for efficient traversal, skipping `<script>`, `<style>`, and already-decoded nodes
- **Dynamic content**: A `MutationObserver` with debouncing rescans the page when new DOM nodes are added

## License

MIT
