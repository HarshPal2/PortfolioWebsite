/**
 * GPU Frame Engine for the room-transition image sequences.
 *
 * Sequence frames are fetched as compressed bytes and decoded OFF the main thread with
 * createImageBitmap, already scaled down to the screen size (the source frames are 3840x3840,
 * ~59 MB each when decoded). The resulting ImageBitmaps are GPU-ready, so drawImage only composites.
 * Decoded bitmaps live in a pool with a fixed memory budget; the rest are close()d, which releases
 * their memory immediately instead of leaving it to the browser's image cache.
 *
 * GpuFrame mimics the parts of HTMLImageElement that script.js uses (src, complete,
 * naturalWidth/Height, decode(), onload, load/error events), so callers work unchanged.
 * Browsers that cannot do this (or file:// previews) get plain <img> elements, as before.
 */
(function () {
  'use strict';

  const SUPPORTED =
    typeof createImageBitmap === 'function' &&
    typeof fetch === 'function' &&
    typeof EventTarget === 'function' &&
    location.protocol !== 'file:';

  let resizeUnsupported = false; // set if the browser ignores createImageBitmap resize options
  let activeFrame = null;         // the frame currently on screen; never evicted

  // Width/height to decode a frame at: big enough to cover the largest viewport this screen can
  // show (canvases are sized in CSS pixels; 1.15 leaves room for the parallax), never above source.
  function targetSize(w, h) {
    const longSide = Math.max(
      (window.screen && window.screen.width) || 0,
      (window.screen && window.screen.height) || 0,
      window.innerWidth,
      window.innerHeight
    ) * 1.15;
    const ratio = w / h;
    const width = Math.min(w, Math.ceil(longSide * Math.max(1, ratio)));
    return { width, height: Math.max(1, Math.round(width / ratio)) };
  }

  // Reads the image size from an AVIF/HEIF 'ispe' box without decoding (the largest one wins, so a
  // grid image reports its full size rather than a tile's).
  function readIspeSize(buffer) {
    const length = Math.min(buffer.byteLength, 8192);
    const bytes = new Uint8Array(buffer, 0, length);
    const view = new DataView(buffer);
    let best = null;
    for (let i = 4; i + 16 <= length; i++) {
      if (bytes[i] === 0x69 && bytes[i + 1] === 0x73 && bytes[i + 2] === 0x70 && bytes[i + 3] === 0x65) {
        const w = view.getUint32(i + 8);
        const h = view.getUint32(i + 12);
        if (w > 0 && h > 0 && (!best || w > best.w)) best = { w, h };
      }
    }
    return best;
  }

  const BitmapPool = {
    _frames: new Set(), // insertion order = least recently used first
    _bytes: 0,
    _budget: (() => {
      const mem = navigator.deviceMemory || 8; // GB; Chromium only, others assume a capable device
      if (mem <= 2) return 160 * 1024 * 1024;
      if (mem <= 4) return 256 * 1024 * 1024;
      return 400 * 1024 * 1024;
    })(),

    touch(frame) {
      if (!this._frames.has(frame)) return;
      this._frames.delete(frame);
      this._frames.add(frame);
    },

    add(frame, bytes) {
      frame._bitmapBytes = bytes;
      this._frames.add(frame);
      this._bytes += bytes;
      this._evict();
    },

    remove(frame) {
      if (!this._frames.delete(frame)) return;
      this._bytes -= frame._bitmapBytes || 0;
      frame._bitmapBytes = 0;
    },

    _evict() {
      const now = performance.now();
      for (const frame of Array.from(this._frames)) {
        if (this._bytes <= this._budget) break;
        // Never free what is on screen or what playback is about to draw.
        if (frame === activeFrame || frame._pinnedUntil > now) continue;
        frame._dropBitmap();
      }
    },

    stats() {
      return { bitmaps: this._frames.size, megabytes: Math.round(this._bytes / 1048576), budgetMegabytes: Math.round(this._budget / 1048576) };
    }
  };

  class GpuFrame extends EventTarget {
    constructor() {
      super();
      this._isGpuFrame = true;
      this._targetSrc = '';
      this._src = '';
      this._state = 'idle'; // idle | loading | loaded | error
      this._gen = 0;        // bumped on release so stale async work is ignored
      this._blob = null;
      this._w = 0;
      this._h = 0;
      this._bitmap = null;
      this._bitmapBytes = 0;
      this._fallbackImg = null;
      this._fallbackUrl = null;
      this._loadPromise = null;
      this._decodePromise = null;
      this._pinnedUntil = 0;
      this.onload = null;
      this.onerror = null;
    }

    get src() { return this._src; }
    set src(value) {
      if (!value) { this.release(); return; }
      if (value === this._src) return;
      this.release();
      this._src = value;
      this._startLoad();
    }

    removeAttribute(name) {
      if (name === 'src') this.release();
    }

    // Same meaning as HTMLImageElement.complete: true with no src, or once the request has settled.
    get complete() { return !this._src || this._state === 'loaded' || this._state === 'error'; }
    get naturalWidth() { return this._state === 'loaded' ? this._w : 0; }
    get naturalHeight() { return this._state === 'loaded' ? this._h : 0; }

    // What drawImage can use right now without a main-thread decode (null if not decoded yet).
    get drawable() {
      if (this._bitmap) { BitmapPool.touch(this); return this._bitmap; }
      return this._fallbackImg;
    }

    // Resolves once the compressed bytes are here (no decode, no GPU memory used).
    whenLoaded() {
      return this._loadPromise || Promise.resolve();
    }

    // Resolves once the frame is decoded and ready to draw; rejects if it failed or has no src.
    decode() {
      if (!this._src) return Promise.reject(new Error('GpuFrame has no src'));
      return this.whenLoaded().then(() => {
        if (this._state !== 'loaded') throw new Error('GpuFrame failed to load');
        return this._ensureDecoded();
      });
    }

    // Keep this frame's bitmap from being evicted for the next `ms` milliseconds.
    pin(ms) {
      this._pinnedUntil = Math.max(this._pinnedUntil, performance.now() + ms);
    }

    _startLoad() {
      const gen = this._gen;
      const src = this._src;
      this._state = 'loading';
      this._loadPromise = fetch(src)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((buffer) => {
          if (gen !== this._gen) return;
          this._blob = new Blob([buffer], { type: 'image/avif' });
          const size = readIspeSize(buffer);
          if (size) {
            this._w = size.w;
            this._h = size.h;
            return;
          }
          // No size box: decode once just to learn the size.
          return this._decodeBlob(gen);
        })
        .catch(() => (gen === this._gen ? this._loadViaImage(gen) : undefined))
        .then(() => {
          if (gen !== this._gen) return;
          const ok = this._w > 0 && !!(this._blob || this._fallbackImg);
          this._state = ok ? 'loaded' : 'error';
          const event = new Event(ok ? 'load' : 'error');
          const handler = ok ? this.onload : this.onerror;
          if (typeof handler === 'function') {
            try { handler.call(this, event); } catch (e) { console.error(e); }
          }
          this.dispatchEvent(event);
        });
    }

    // Fallback when fetch or createImageBitmap fails: a plain <img>, which is what the site used
    // before (the browser decodes it on the main thread when first drawn).
    _loadViaImage(gen) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          if (gen === this._gen) {
            this._blob = null;
            this._fallbackImg = img;
            this._w = img.naturalWidth;
            this._h = img.naturalHeight;
          }
          resolve();
        };
        img.onerror = () => resolve();
        img.src = this._src;
      });
    }

    _ensureDecoded() {
      if (this._bitmap) { BitmapPool.touch(this); return Promise.resolve(); }
      if (this._fallbackImg) return Promise.resolve();
      if (!this._decodePromise) {
        const gen = this._gen;
        this._decodePromise = this._decodeBlob(gen).finally(() => {
          if (gen === this._gen) this._decodePromise = null;
        });
      }
      return this._decodePromise;
    }

    _decodeBlob(gen) {
      if (!this._blob) return Promise.reject(new Error('GpuFrame has no data'));
      if (resizeUnsupported) return this._decodeViaObjectUrl(gen);

      const known = this._w > 0;
      const target = known ? targetSize(this._w, this._h) : null;
      const options = target
        ? { resizeWidth: target.width, resizeHeight: target.height, resizeQuality: 'high' }
        : {};
      return createImageBitmap(this._blob, options).then((bitmap) => {
        if (gen !== this._gen) { bitmap.close(); return; }
        if (!known) {
          this._w = bitmap.width;
          this._h = bitmap.height;
          bitmap.close(); // decoded at full size only to learn it; re-decoded at screen size later
          return;
        }
        if (bitmap.width !== target.width || bitmap.height !== target.height) {
          // The browser ignored the resize options; full-size bitmaps are far too big to pool.
          bitmap.close();
          resizeUnsupported = true;
          return this._decodeViaObjectUrl(gen);
        }
        this._bitmap = bitmap;
        BitmapPool.add(this, bitmap.width * bitmap.height * 4);
      });
    }

    _decodeViaObjectUrl(gen) {
      const img = new Image();
      const url = URL.createObjectURL(this._blob);
      img.src = url;
      return img.decode().then(() => {
        if (gen !== this._gen) { URL.revokeObjectURL(url); return; }
        this._fallbackImg = img;
        this._fallbackUrl = url;
      }, (err) => {
        URL.revokeObjectURL(url);
        throw err;
      });
    }

    // Free the decoded pixels but keep the compressed bytes, so the frame can be re-decoded.
    _dropBitmap() {
      if (this._bitmap) {
        this._bitmap.close();
        this._bitmap = null;
      }
      BitmapPool.remove(this);
    }

    // Free everything; the frame goes back to its unrequested state.
    release() {
      this._gen++;
      this._dropBitmap();
      if (this._fallbackUrl) URL.revokeObjectURL(this._fallbackUrl);
      this._fallbackUrl = null;
      this._fallbackImg = null;
      this._blob = null;
      this._w = 0;
      this._h = 0;
      this._src = '';
      this._state = 'idle';
      this._loadPromise = null;
      this._decodePromise = null;
      this._pinnedUntil = 0;
    }
  }

  window.GpuFrames = {
    supported: SUPPORTED,

    createFrame() {
      return SUPPORTED ? new GpuFrame() : new Image();
    },

    // The image to hand to drawImage right now, or null if it still has to be decoded.
    drawSource(img) {
      if (!img) return null;
      return img._isGpuFrame ? img.drawable : img;
    },

    // Can this frame be drawn this instant without a main-thread decode?
    isDrawable(img) {
      if (!img || img.naturalWidth === 0) return false;
      return img._isGpuFrame ? !!img.drawable : true;
    },

    setActiveFrame(img) {
      activeFrame = img;
    },

    // Wait for the download only (no decode), so background preloading uses no GPU memory.
    whenLoaded(img) {
      return img && img._isGpuFrame ? img.whenLoaded() : null;
    },

    // Start decoding the next `count` frames of a playback so they are ready before they are drawn.
    prefetch(frames, fromIdx, endIdx, step, count) {
      for (let i = fromIdx, n = 0; n < count && (step > 0 ? i <= endIdx : i >= endIdx); i += step, n++) {
        const img = frames[i];
        if (!img || !img._isGpuFrame) continue;
        if (!img.src && img._targetSrc) img.src = img._targetSrc;
        img.pin(1500);
        img.decode().catch(() => {});
      }
    },

    // Free every frame of an evicted sequence (except the one on screen).
    releaseFrames(frames) {
      (frames || []).forEach((img) => {
        if (img && img._isGpuFrame && img !== activeFrame) img.release();
      });
    },

    stats() {
      return BitmapPool.stats();
    }
  };
})();
