/* Case Study Book: prototype.
   - The book slides in from the top edge onto the counter (like the reference: it turns a little
     while it travels and settles at a slight angle).
   - Tap it to open: contents page to pick a case study, then turn pages (drag a corner, tap a page
     edge, use the arrow buttons or the arrow keys).
   - Photographic prints sit inside the pages; tap one to take it out onto the counter, tap again
     to put it back.
   - Light: the jaali pattern of the counter render is drawn over the book and the prints (multiply,
     plus a warm glow), and they cast soft shadows only where the sun reaches the marble. */
(function () {
  'use strict';

  var C = window.BOOK_CONTENT;
  var PageFlip = window.St && window.St.PageFlip;
  if (!C || !PageFlip) return;

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MARBLE = { l: 0, t: 23.1, r: 89.5, b: 77.0 };     // % of the square counter render
  var MARK = '<svg viewBox="0 0 401.96 417.49" aria-hidden="true"><g fill="currentColor"><circle cx="324.34" cy="52.16" r="50.5"/><path d="M0,417.49V129.46C0,81.8,25.75,40.17,64.09,17.68,83.27,6.46,105.62,0,129.46,0s46.19,6.46,65.37,17.71c38.34,22.48,64.06,64.09,64.06,111.75v125.89c0,5.26,4.28,9.54,9.54,9.54h25.89c5.26,0,9.54,4.28,9.54,9.54v24.52c0,5.26,4.28,9.54,9.54,9.54h35.42c5.26,0,9.54,4.28,9.54,9.54v24.52c0,5.26,4.28,9.54,9.54,9.54h24.52c5.26,0,9.54,4.28,9.54,9.54v55.86h-34.07v-43.6c0-5.26-4.28-9.54-9.54-9.54h-24.52c-5.26,0-9.54-4.28-9.54-9.54v-25.89c0-5.26-4.28-9.54-9.54-9.54l-33.84-.21c-5.26,0-9.54-4.28-9.54-9.54v-23.16c0-5.26-4.28-9.54-9.54-9.54l-56.07.21v140.33h-10.93V130.58c.03-.35.03-.74.03-1.12s0-.74-.03-1.12c-.57-35.62-29.65-64.28-65.37-64.28s-64.8,28.67-65.37,64.28c-.03.38-.03.74-.03,1.12s0,.76.03,1.12v286.91"/></g></svg>';

  var $ = function (id) { return document.getElementById(id); };
  var square = $('square'), wrap = $('book-wrap'), bookEl = $('book'), catcher = $('book-catch');
  var hint = $('hint'), controls = $('controls'), printLayer = $('print-layer');
  var cvShadow = $('fx-shadow'), cvLight = $('fx-light'), cvGlow = $('fx-glow');
  var cvPShadow = document.createElement('canvas');
  cvPShadow.className = 'fx fx-pshadow';
  cvPShadow.setAttribute('aria-hidden', 'true');
  printLayer.parentNode.insertBefore(cvPShadow, printLayer);

  // z-order: counter, book shadows, book, print shadows, loose prints, light, UI
  cvShadow.style.zIndex = 1; $('stage').style.zIndex = 2; cvPShadow.style.zIndex = 3;
  printLayer.style.zIndex = 4; cvLight.style.zIndex = 5; cvGlow.style.zIndex = 5;

  // ---------- images used for the light ----------
  var IMG = {};
  var toLoad = { light: 'img/lightmap.webp?v=2', glow: 'img/glow.webp?v=2', alpha: 'img/litalpha.webp?v=2' };
  Object.keys(toLoad).forEach(function (k) {
    var im = new Image(); im.decoding = 'async'; im.src = toLoad[k];
    im.onload = function () { IMG[k] = im; dirty(); };
    IMG[k + '_el'] = im;
  });

  // ---------- geometry ----------
  var G = null;                          // layout
  var pose = { x: 0, y: 0, r: 0, h: 0, k: 1 };  // offset from the open position, rotation, lift (0 = on the counter), scale
  var CLOSED_SCALE = 0.66;                // the closed book on the counter; it comes up to full size when tapped
  var state = 'away';                    // away, arriving, closed, opening, open, closing
  var flip = null, pages = [], tocStarts = [];

  function layout() {
    var vw = window.innerWidth, vh = window.innerHeight;
    var portraitView = vw < 760 || vw < vh * 0.95;
    // The counter is the last frame of the house's walk to the counter (3:2), centred in a square
    // image. Fit it exactly as the house canvas does (cover), so nothing shifts or brightens.
    var s = Math.max(vw, vh * 1.5), ox = (vw - s) / 2, oy = (vh - s) / 2;
    if (HOUSE) {
      // embedded after the walk: the house's own last frame is the counter; line up with it exactly
      s = HOUSE.width; ox = HOUSE.left; oy = HOUSE.top - (s - HOUSE.height) / 2;
    } else if (portraitView) {
      // zoom in so the marble covers the whole screen, centred a little left of the marble's middle
      s = Math.max(vw, vh / 0.5, vh * 1.5);
      ox = vw / 2 - s * 0.42; oy = vh / 2 - s * ((MARBLE.t + MARBLE.b) / 200);
    }
    square.style.width = s + 'px'; square.style.height = s + 'px';
    square.style.left = ox + 'px'; square.style.top = oy + 'px';
    var X = function (p) { return ox + s * p / 100; }, Y = function (p) { return oy + s * p / 100; };
    var portrait = vw < 760 || vw < vh * 0.95;
    var ratio = 0.72, pw, ph, cx, cy;
    if (portrait) {
      pw = Math.min(vw - 28, (vh - 170) * ratio, 460);
      ph = pw / ratio;
      cx = vw / 2; cy = Math.max(70 + ph / 2, (vh - 84) / 2 + 20);
    } else {
      // held close to the camera: the open book fills most of the screen (about 80% of its
      // height, at most 78% of its width), centred, clear of the back link and the controls
      var aT = 56, aB = vh - 84;
      ph = Math.min(aB - aT, vh * 0.8, vw * 0.78 / 2 / ratio);
      pw = ph * ratio;
      cx = vw / 2; cy = (aT + aB) / 2;
    }
    pw = Math.floor(pw); ph = Math.floor(ph);
    var bw = portrait ? pw : pw * 2;
    G = { vw: vw, vh: vh, s: s, ox: ox, oy: oy, portrait: portrait, pw: pw, ph: ph, bw: bw,
          left: Math.round(cx - bw / 2), top: Math.round(cy - ph / 2),
          // closed: only the cover shows (right half in a spread), moved so the cover is centred
          closedDx: portrait ? 0 : -pw / 2 };
    wrap.style.left = G.left + 'px'; wrap.style.top = G.top + 'px';
    wrap.style.width = bw + 'px'; wrap.style.height = ph + 'px';
    document.documentElement.style.setProperty('--page-w', pw + 'px');
    document.documentElement.style.setProperty('--page-h', ph + 'px');
    [cvShadow, cvLight, cvGlow, cvPShadow].forEach(function (c) {
      var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); c._dpr = dpr;
    });
    // the click area of the closed book is the cover
    var cl = portrait ? 0 : pw;
    catcher.style.left = cl + 'px'; catcher.style.top = '0px';
    catcher.style.width = pw + 'px'; catcher.style.height = ph + 'px';
  }

  var edges = document.createElement('div');
  edges.className = 'book-edges';
  edges.setAttribute('aria-hidden', 'true');
  wrap.insertBefore(edges, wrap.firstChild);
  function coverBox() { return G.portrait ? [0, G.pw] : [G.pw, 2 * G.pw]; }
  function bookIsShut() { return state === 'away' || state === 'arriving' || state === 'closed' || state === 'lifting' || state === 'landing'; }
  function applyPose() {
    var cb = coverBox();
    var ocx = (cb[0] + cb[1]) / 2;
    wrap.style.transformOrigin = ocx + 'px ' + (G.ph / 2) + 'px';
    wrap.style.transform = 'translate(' + pose.x.toFixed(2) + 'px,' + pose.y.toFixed(2) + 'px) rotate(' + pose.r.toFixed(3) + 'deg) scale(' + pose.k.toFixed(4) + ')';
    placeEdges();
    alignPageLight();
    needs = true; draw();   // same frame as the transform, so the light never lags behind the book
  }
  // line each page's light up with the counter, for where that page lies when the book is open
  function alignPageLight() {
    if (!bookEl || !G) return;
    var x0 = G.left + pose.x, y0 = G.top + pose.y, st = bookEl.style;
    st.setProperty('--ls', G.s + 'px');
    st.setProperty('--bpl', (G.ox - x0) + 'px ' + (G.oy - y0) + 'px');
    st.setProperty('--bpr', (G.ox - x0 - G.pw) + 'px ' + (G.oy - y0) + 'px');
    bookEl.classList.toggle('lit-pages', !bookIsShut());
  }
  // the block of pages under whatever is lying open (or the cover when shut)
  function placeEdges() {
    var l, w;
    if (bookIsShut()) { var cb = coverBox(); l = cb[0]; w = cb[1] - cb[0]; }
    else {
      var rs = flatRects();
      if (!rs.length) { edges.style.width = '0px'; return; }
      var wr = wrap.getBoundingClientRect();
      var minL = Infinity, maxR = -Infinity;
      rs.forEach(function (r) { minL = Math.min(minL, r.left); maxR = Math.max(maxR, r.right); });
      l = minL - wr.left; w = maxR - minL;
    }
    edges.style.left = l + 'px'; edges.style.width = w + 'px'; edges.style.height = G.ph + 'px';
  }
  // Where the open book is lying, in screen pixels: the page(s) of the current spread, plus the
  // hard board while it is turning. (PageFlip keeps other pages in the DOM, parked out of sight,
  // so its elements can't be used directly.)
  function visibleRects() {
    var out = [];
    if (!flip) return out;
    var x0 = G.left + pose.x, y0 = G.top + pose.y;
    var box = function (l) { return { left: l, top: y0, right: l + G.pw, bottom: y0 + G.ph, width: G.pw, height: G.ph }; };
    if (G.portrait) out.push(box(x0));
    else {
      var idx = flip.getCurrentPageIndex(), n = flip.getPageCount();
      if (idx <= 0) out.push(box(x0 + G.pw));
      else if (idx >= n - 1) out.push(box(x0));
      else { out.push(box(x0)); out.push(box(x0 + G.pw)); }
    }
    return out;
  }
  // A hard board mid-turn, as its exact projected outline (not its bounding box, which
  // reaches above and below the page and painted dark wedges onto the counter).
  function hardTurning() {
    var res = [];
    if (!bookEl) return res;
    var items = bookEl.querySelectorAll('.stf__item.--hard');
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      var m = /rotateY\((-?[\d.e-]+)deg\)/.exec(it.style.transform || '');
      if (it.style.display === 'none' || !m) continue;
      var a = parseFloat(m[1]);
      if (Math.abs(a) < 0.01 || Math.abs(a) > 179.99) continue;  // lying flat: counted with the spread
      res.push({ el: it, a: a * Math.PI / 180 });
    }
    return res;
  }
  // The halves with paper lying flat on them. While a hard board turns, a half the board has
  // lifted off may be bare counter, so read what PageFlip is actually showing flat.
  function flatRects() {
    if (!hardTurning().length) return visibleRects();
    var x0 = G.left + pose.x, y0 = G.top + pose.y, halves = {};
    var items = bookEl.querySelectorAll('.stf__item');
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      if (it.style.display === 'none' || /rotate/.test(it.style.transform || '') || /polygon/.test(it.style.clipPath || '')) continue;
      var r = it.getBoundingClientRect();
      if (r.width < 4) continue;
      halves[(r.left + r.width / 2) < x0 + G.pw ? 'l' : 'r'] = true;
    }
    var out = [], box = function (l) { return { left: l, top: y0, right: l + G.pw, bottom: y0 + G.ph, width: G.pw, height: G.ph }; };
    if (G.portrait) { if (halves.l || halves.r) out.push(box(x0)); return out; }
    if (halves.l) out.push(box(x0));
    if (halves.r) out.push(box(x0 + G.pw));
    return out;
  }
  function turningBoards() {
    var out = [];
    hardTurning().forEach(function (t) {
      var it = t.el, blk = it.offsetParent || it.parentNode;
      var br = blk.getBoundingClientRect();
      var sx = br.width / (blk.offsetWidth || br.width), sy = br.height / (blk.offsetHeight || br.height);
      var cx = blk.offsetWidth / 2, cy = blk.offsetHeight / 2;
      var tm = /translate3d\((-?[\d.]+)px/.exec(it.style.transform || ''), tx = tm ? parseFloat(tm[1]) : 0;
      var om = (it.style.transformOrigin || '0px 0px').split(' '), ox = parseFloat(om[0]) || 0;
      var L = it.offsetLeft, T = it.offsetTop, W = it.offsetWidth, H = it.offsetHeight;
      var c = Math.cos(t.a), sn = Math.sin(t.a);
      if (c * 1 !== c) return;
      var pts = [[0, 0], [W, 0], [W, H], [0, H]].map(function (p) {
        var dx = p[0] - ox;
        var X = L + ox + tx + dx * c, Z = -dx * sn, Y = T + p[1];
        var f = 2000 / (2000 - Z);
        return [br.left + (cx + (X - cx) * f) * sx, br.top + (cy + (Y - cy) * f) * sy];
      });
      out.push(pts);
    });
    return out;
  }

  // ---------- building the pages ----------
  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var tiltSeq = [-1.6, 1.2, -0.7, 1.8, -1.1, 0.6];
  var tiltI = 0;

  function makePrint(src, alt, cap, w, hgt, maxW, maxH, video) {
    var b = h('button', 'print');
    b.type = 'button';
    b.setAttribute('aria-label', 'Take out the print' + (cap ? ': ' + cap : (alt ? ': ' + alt : '')));
    b.style.setProperty('--tilt', tiltSeq[tiltI++ % tiltSeq.length] + 'deg');
    var r = (w && hgt) ? w / hgt : 1.4;
    var iw = Math.min(maxW - 18, (maxH - (cap ? 44 : 9) - 9) * r);
    iw = Math.max(120, Math.floor(iw));
    var im = h('img');
    im.src = src; im.alt = alt || ''; im.decoding = 'async';
    im.width = iw; im.height = Math.round(iw / r);
    im.style.width = iw + 'px'; im.style.height = Math.round(iw / r) + 'px';
    b.style.width = (iw + 18) + 'px';
    b.appendChild(im);
    if (cap) { var c = h('span', 'cap'); c.textContent = cap; b.appendChild(c); }
    if (video) {
      // a film print: a play mark on the still; taking it out plays the film
      b.classList.add('is-film');
      b.setAttribute('aria-label', 'Play the film' + (cap ? ': ' + cap : (alt ? ': ' + alt : '')));
      var pm = h('span', 'play-mark'); pm.setAttribute('aria-hidden', 'true'); b.appendChild(pm);
      pm.style.top = (9 + Math.round(iw / r) / 2) + 'px';
    }
    b._data = { src: src, alt: alt, cap: cap, r: r, video: video || null };
    return b;
  }

  // Flow a list of block elements into pages of the current size.
  function flow(blocks, run) {
    var meas = h('div', 'measure');
    var pg = h('div', 'page');
    pg.style.position = 'relative';
    pg.style.width = G.pw + 'px'; pg.style.height = G.ph + 'px';
    var inner = h('div', 'page-inner');
    pg.appendChild(inner); meas.appendChild(pg); document.body.appendChild(meas);
    var out = [], cur = [];
    // overflow = any block reaching into the bottom margin (where the page number sits)
    function over() {
      var limit = inner.clientHeight - 46, k = inner.children, last = 0;
      for (var i = 0; i < k.length; i++) last = Math.max(last, k[i].offsetTop + k[i].offsetHeight);
      return last > limit;
    }
    function push() {
      // never end a page on a heading or a label
      var carry = [];
      while (cur.length > 1 && /^(H2|H3|H4)$/.test(cur[cur.length - 1].tagName) || (cur.length > 1 && cur[cur.length - 1].classList && cur[cur.length - 1].classList.contains('kicker'))) {
        carry.unshift(cur.pop());
      }
      out.push(cur); cur = [];
      inner.innerHTML = '';
      carry.forEach(function (n) { inner.appendChild(n); cur.push(n); });
    }
    blocks.forEach(function (node) {
      if (node._break && cur.length) push();
      inner.appendChild(node);
      if (!over()) { cur.push(node); return; }
      inner.removeChild(node);
      var splittable = /^(P|BLOCKQUOTE)$/.test(node.tagName) && !node.classList.contains('kicker');
      if (splittable) {
        var words = node.textContent.split(/\s+/), lo = 0, hi = words.length;
        var trial = node.cloneNode(false);
        inner.appendChild(trial);
        while (lo < hi) { var mid = Math.ceil((lo + hi) / 2); trial.textContent = words.slice(0, mid).join(' '); if (over()) hi = mid - 1; else lo = mid; }
        inner.removeChild(trial);
        if (lo >= 4 && words.length - lo < 3) lo = Math.max(4, words.length - 3);   // no one- or two-word widows
        if (lo >= 4 && words.length - lo >= 1) {
          var a = node.cloneNode(false); a.textContent = words.slice(0, lo).join(' ');
          inner.appendChild(a); cur.push(a);
          push();
          var rest = node.cloneNode(false); rest.textContent = words.slice(lo).join(' ');
          rest.classList.add('cont');
          inner.appendChild(rest); cur.push(rest);
          return;
        }
      }
      // a print may shrink a little to use the space left on the page
      if (node.classList && node.classList.contains('print') && cur.length) {
        var used = 0;
        cur.forEach(function (n) { used = Math.max(used, n.offsetTop + n.offsetHeight); });
        var img = node.querySelector('img');
        var free = inner.clientHeight - 46 - used - 28 - (node.querySelector('.cap') ? 44 : 9);
        var ih = parseFloat(img.style.height), iw = parseFloat(img.style.width);
        if (free >= Math.max(140, ih * 0.5)) {
          var f = free / ih;
          img.style.width = Math.floor(iw * f) + 'px'; img.style.height = Math.floor(ih * f) + 'px';
          node.style.width = (Math.floor(iw * f) + 18) + 'px';
          inner.appendChild(node);
          if (!over()) { cur.push(node); return; }
          inner.removeChild(node);
          img.style.width = iw + 'px'; img.style.height = ih + 'px'; node.style.width = (iw + 18) + 'px';
        }
      }
      if (cur.length) push();
      inner.appendChild(node); cur.push(node);
    });
    if (cur.length) out.push(cur);
    document.body.removeChild(meas);
    return out.map(function (nodes) { return { run: run, nodes: nodes }; });
  }

  function glusightBlocks(p) {
    var list = [];
    var innerW = G.pw - 80, maxH = G.ph * 0.52;
    p.sections.forEach(function (sec, si) {
      var first = true;
      sec.forEach(function (b) {
        var n;
        switch (b.t) {
          case 'kicker': n = h('p', 'kicker'); n.textContent = b.x; break;
          case 'h1': n = h('h2', 'title'); n.textContent = b.x; break;
          case 'h2': n = h('h2', 'sec'); n.textContent = b.x; break;
          case 'h3': n = h('h3'); n.textContent = b.x; break;
          case 'h4': n = h('h4'); n.textContent = b.x; break;
          case 'quote': n = h('blockquote'); n.textContent = b.x; break;
          case 'li': n = h('ul'); var li = h('li'); li.textContent = b.x; n.appendChild(li); break;
          case 'cap': n = h('p', 'small'); n.textContent = b.x; break;
          case 'photo': n = makePrint(b.src, b.alt, b.cap, b.w, b.h, innerW, maxH); break;
          default: n = h('p', b.lead ? 'lead' : (b.small ? 'small' : '')); n.textContent = b.x;
        }
        if (first) { n._break = true; first = false; }
        list.push(n);
      });
    });
    return list;
  }

  function visualBlocks(p) {
    var list = [], innerW = G.pw - 80, maxH = G.ph * 0.6;
    p.slides.forEach(function (s) {
      var pr = makePrint(s.src, s.alt, '', s.w, s.h, innerW, maxH, s.video);
      pr._break = true;
      list.push(pr);
      var t = h('h3'); t.textContent = s.title; list.push(t);
      var d = h('p'); d.textContent = s.text; list.push(d);
    });
    return list;
  }

  function opener(p) {
    var box = h('div', 'opener');
    box.appendChild(h('p', 'kicker', esc(p.label === 'GluSight' ? 'Case study' : 'Visual project')));
    box.appendChild(h('h2', 'title', esc(p.label)));
    box.appendChild(h('div', 'rule'));
    if (p.meta) box.appendChild(h('p', 'meta', esc(p.meta)));
    if (p.overview) box.appendChild(h('p', 'lead', esc(p.overview.text)));
    return { run: p.label, nodes: [box] };
  }

  function buildPages() {
    tiltI = 0;
    var body = [];
    tocStarts = [];
    C.projects.forEach(function (p) {
      // every project opens on a fresh spread: its first page is a left-hand page (odd index)
      if (!G.portrait && (3 + body.length) % 2 === 0) body.push({ nodes: [], run: '', blank: true });
      tocStarts.push(3 + body.length);
      if (p.sections) body = body.concat(flow(glusightBlocks(p), p.label));
      else { body.push(opener(p)); body = body.concat(flow(visualBlocks(p), p.label)); }
    });

    var list = [];
    // 0 front cover
    list.push({ cover: true, html: '<div class="cover-frame"></div><div class="page-inner">' + MARK + '<h1>Case Studies</h1><div class="rule"></div><div class="by">Harsh Pal</div></div>' });
    // 1 ex libris, 2 contents
    list.push({ inside: true, html: '<div class="page-inner"><div class="ex-libris" role="img" aria-label="Harsh Pal">' + MARK + '</div></div>' });
    var toc = '<div class="page-inner"><p class="kicker">Inside</p><h2 class="title">Contents</h2><div class="rule"></div><ol class="toc-list">';
    C.projects.forEach(function (p, i) {
      toc += '<li><button type="button" class="toc-btn" data-page="' + tocStarts[i] + '"><span class="t">' + esc(p.label) + '</span><span class="dots"></span><span class="pg">' + tocStarts[i] + '</span></button></li>';
    });
    toc += '</ol></div>';
    list.push({ html: toc });
    body.forEach(function (b) { list.push({ body: b }); });
    // inside back cover (board), keeping the count even so the back cover closes on the left
    if (list.length % 2 === 1) list.push({ html: '<div class="page-inner"></div>' });
    list.push({ inside: true, html: '<div class="page-inner"></div>' });
    list.push({ cover: true, back: true, html: '<div class="cover-frame"></div><div class="page-inner">' + MARK + '<div class="by">harshdesignspal.com</div></div>' });
    return list;
  }

  function renderPages(list) {
    bookEl.innerHTML = '';
    var els = [];
    list.forEach(function (d, i) {
      var pg = h('div', 'page' + (d.cover ? ' cover' : '') + (d.back ? ' back' : '') + (d.inside ? ' endpaper' : ''));
      if (d.cover || d.inside) pg.setAttribute('data-density', 'hard');
      if (d.body) {
        var inner = h('div', 'page-inner');
        d.body.nodes.forEach(function (n) { inner.appendChild(n); });
        pg.appendChild(inner);
        var run = h('div', 'page-run'); run.textContent = d.body.run; pg.appendChild(run);
      } else {
        pg.innerHTML = d.html;
      }
      if (!d.cover && !d.inside && i > 2 && !(d.body && d.body.blank)) { var num = h('div', 'page-num'); num.textContent = i; pg.appendChild(num); }
      // the jaali light lives on the paper itself, so it can never fall on bare counter
      pg.classList.add(!G.portrait && i % 2 === 0 ? 'side-r' : 'side-l');
      var pl = h('div', 'page-light'); pl.setAttribute('aria-hidden', 'true'); pg.appendChild(pl);
      var pgl = h('div', 'page-glow'); pgl.setAttribute('aria-hidden', 'true'); pg.appendChild(pgl);
      els.push(pg);
      bookEl.appendChild(pg);
    });
    return els;
  }

  var turning = false;
  function followTurn() { if (!turning) { dirty(); return; } needs = true; draw(); requestAnimationFrame(followTurn); }
  function initFlip(startPage) {
    if (flip) { try { flip.destroy(); } catch (e) {} flip = null; bookEl = document.createElement('div'); bookEl.className = 'book'; bookEl.id = 'book'; wrap.insertBefore(bookEl, catcher); }
    pages = renderPages(buildPages());
    flip = new PageFlip(bookEl, {
      width: G.pw, height: G.ph, size: 'fixed', autoSize: true,
      showCover: true, usePortrait: G.portrait, startPage: startPage || 0,
      drawShadow: true, maxShadowOpacity: 0.28, flippingTime: reduceMotion ? 300 : 900,
      mobileScrollSupport: false, showPageCorners: false, disableFlipByClick: true, clickEventForward: false
    });
    flip.loadFromHTML(pages);
    flip.on('flip', onFlip);
    flip.on('changeState', function (e) {
      turning = e.data === 'flipping' || e.data === 'user_fold' || e.data === 'fold_corner';
      if (turning) followTurn();
      dirty();
    });
    // clicks inside the pages: contents entries and prints. Pressing on them must not start a page
    // turn, so the press is stopped before the page-turn code sees it.
    bookEl.addEventListener('click', onBookClick);
    ['mousedown', 'touchstart', 'pointerdown'].forEach(function (ev) {
      bookEl.addEventListener(ev, function (e) {
        if (e.target.closest && e.target.closest('.print, .toc-btn')) e.stopPropagation();
      }, { capture: true, passive: true });
    });
    updateControls();
  }

  // ---------- states ----------
  function tween(dur, fn, done) {
    if (reduceMotion) dur = Math.min(dur, 1);
    var t0 = performance.now();
    (function tick(now) {
      var t = Math.min(1, (now - t0) / dur);
      fn(t);
      if (t < 1) requestAnimationFrame(tick); else if (done) done();
    })(t0);
  }
  var easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };
  var easeInOut = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

  function restClosed() { return { x: G.closedDx + G.pw * 0.03, y: G.ph * 0.04, r: -3.2, k: CLOSED_SCALE }; }
  var HELD = 0.3;   // how far the open book is lifted towards the camera (drives its shadow)

  function arrive() {
    state = 'arriving';
    catcher.hidden = false;
    var end = restClosed();
    var start = { x: end.x + G.vw * 0.06, y: -(G.top + G.ph * 1.15), r: 21 };
    tween(1300, function (t) {
      var e = easeOut(t);
      pose.x = start.x + (end.x - start.x) * e;
      pose.y = start.y + (end.y - start.y) * e;
      // the turn lags the slide a little and settles past the end, like paper sliding on stone
      var er = 1 - Math.pow(1 - t, 2.4);
      var settle = Math.sin(Math.min(1, t * 1.15) * Math.PI) * -2.2 * (t > 0.6 ? (1 - t) / 0.4 : 1);
      pose.r = start.r + (end.r - start.r) * er + (t > 0.55 ? settle : 0);
      pose.h = Math.max(0, 1 - t * 1.25);
      applyPose();
    }, function () {
      pose.h = 0; applyPose();
      state = 'closed';
      hint.classList.add('is-on');
    });
  }

  function openBook(toPage) {
    if (state !== 'closed') return;
    state = 'lifting';
    hint.classList.remove('is-on');
    catcher.hidden = true;
    var from = { x: pose.x, y: pose.y, r: pose.r, k: pose.k, h: pose.h };
    var flipT = reduceMotion ? 300 : 900;
    // 1. the book comes up off the counter, straightens and grows towards the camera
    tween(760, function (t) {
      var e = easeInOut(t);
      pose.x = from.x + (G.closedDx - from.x) * e; pose.y = from.y * (1 - e); pose.r = from.r * (1 - e);
      pose.k = from.k + (1 - from.k) * e; pose.h = from.h + (HELD - from.h) * e;
      applyPose();
    }, function () {
      // 2. the cover opens and the spread slides to the middle
      state = 'opening';
      if (typeof toPage === 'number' && toPage > 1) flip.flip(toPage); else flip.flipNext();
      var x0 = pose.x;
      tween(flipT, function (t) { pose.x = x0 * (1 - easeInOut(t)); applyPose(); }, function () {
        pose.x = 0; state = 'open'; controls.classList.add('is-on'); updateControls(); applyPose();
      });
    });
  }

  // Open straight at a project's first page, with no slide-in, lift or page turn (from the house index).
  function openAt(projectId) {
    var list = (window.BOOK_CONTENT && window.BOOK_CONTENT.projects) || [];
    var i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === projectId) i = k;
    if (i < 0 || !flip) return false;
    var page = tocStarts[i];
    state = 'open';
    catcher.hidden = true;
    hint.classList.remove('is-on');
    flip.turnToPage(page);
    pose = { x: 0, y: 0, r: 0, k: 1, h: HELD };
    controls.classList.add('is-on');
    updateControls();
    applyPose();
    return true;
  }

  function settleShut() {
    // the shut book goes back down onto the counter, smaller, at a slight angle
    state = 'landing';
    var end = restClosed(), from = { x: pose.x, y: pose.y, r: pose.r, k: pose.k, h: pose.h };
    tween(760, function (t) {
      var e = easeInOut(t);
      pose.x = from.x + (end.x - from.x) * e; pose.y = from.y + (end.y - from.y) * e; pose.r = from.r + (end.r - from.r) * e;
      pose.k = from.k + (end.k - from.k) * e; pose.h = from.h * (1 - e);
      applyPose();
    }, function () { state = 'closed'; catcher.hidden = false; hint.classList.add('is-on'); });
  }

  function closeBook() {
    if (state !== 'open') return;
    state = 'closing';
    controls.classList.remove('is-on');
    var flipT = reduceMotion ? 300 : 900;
    flip.flip(0);
    tween(flipT, function (t) { pose.x = G.closedDx * easeInOut(t); applyPose(); }, settleShut);
  }

  function onFlip(e) {
    updateControls();
    dirty();
    if (state === 'open' && e.data === 0) {
      // the reader closed the cover by hand
      state = 'closing';
      controls.classList.remove('is-on');
      var x0 = pose.x;
      tween(420, function (t) { pose.x = x0 + (G.closedDx - x0) * easeInOut(t); applyPose(); }, settleShut);
    }
  }

  function updateControls() {
    if (!flip) return;
    var i = flip.getCurrentPageIndex(), n = flip.getPageCount();
    $('ctl-prev').disabled = i <= 1;
    $('ctl-next').disabled = i >= n - 2;
  }

  function onBookClick(e) {
    var t = e.target.closest ? e.target.closest('.toc-btn, .print') : null;
    if (!t || state !== 'open') return;
    if (t.classList.contains('toc-btn')) { flip.flip(+t.getAttribute('data-page')); return; }
    takeOut(t);
  }

  // ---------- prints taken out onto the counter ----------
  var loose = null;
  function takeOut(btn) {
    if (loose) return;
    var d = btn._data, img = btn.querySelector('img');
    var rect = img.getBoundingClientRect();
    var r = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : d.r;
    var el = h('div', 'loose-print');
    var im;
    if (d.video) {
      im = h('video');
      im.src = d.video; im.poster = d.src; im.controls = true; im.playsInline = true; im.autoplay = true;
      im.setAttribute('aria-label', d.alt || 'Film');
      el.classList.add('is-film');
      im.addEventListener('click', function (e) { e.stopPropagation(); });   // using the controls must not put the print back
    } else { im = h('img'); im.src = d.src; im.alt = d.alt || ''; }
    el.appendChild(im);
    if (d.cap) { var c = h('div', 'cap'); c.textContent = d.cap; el.appendChild(c); }
    var capH = d.cap ? 46 : 12;
    var maxW = Math.min(G.vw * (G.portrait ? 0.9 : 0.58), 980), maxH = G.vh * 0.74;
    var natW = img.naturalWidth || 1100;
    var iw = Math.min(maxW - 24, (maxH - capH - 12) * r, natW * 1.3);
    var W = iw + 24, H = iw / r + 12 + capH;
    el.style.width = W + 'px';
    printLayer.appendChild(el);
    printLayer.classList.add('is-on');
    var sx = rect.left + rect.width / 2, sy = rect.top + rect.height / 2, s0 = (rect.width + 18) / W;
    var tx = G.vw / 2 + (G.portrait ? 0 : G.vw * 0.03), ty = G.vh / 2 - 10;
    var tilt = parseFloat(getComputedStyle(btn).getPropertyValue('--tilt')) || 0;
    var endR = tilt > 0 ? 2.2 : -2.4;
    loose = { el: el, btn: btn, W: W, H: H, x: sx, y: sy, s: s0, r: tilt, h: 0, from: { sx: sx, sy: sy, s0: s0, r: tilt } };
    btn.style.visibility = 'hidden';
    function set() {
      el.style.transform = 'translate(' + (loose.x - W / 2) + 'px,' + (loose.y - H / 2) + 'px) scale(' + loose.s + ') rotate(' + loose.r + 'deg)';
      dirty();
    }
    tween(820, function (t) {
      var e = easeInOut(t);
      loose.x = sx + (tx - sx) * e; loose.y = sy + (ty - sy) * e - Math.sin(t * Math.PI) * 26;
      loose.s = s0 + (1 - s0) * easeOut(t);
      loose.r = tilt + (endR - tilt) * e;
      loose.h = Math.sin(t * Math.PI) * 0.9;
      set();
    }, function () { loose.h = 0; set(); loose.ready = true; });
    loose.set = set;
  }
  function putBack() {
    if (!loose || !loose.ready) return;
    var L = loose; L.ready = false;
    var film = L.el.querySelector('video'); if (film) film.pause();
    var b = L.btn.querySelector('img').getBoundingClientRect();
    var sx = L.x, sy = L.y, s1 = L.s, r1 = L.r;
    var tx = b.left + b.width / 2, ty = b.top + b.height / 2, ts = (b.width + 18) / L.W, tr = L.from.r;
    tween(640, function (t) {
      var e = easeInOut(t);
      L.x = sx + (tx - sx) * e; L.y = sy + (ty - sy) * e - Math.sin(t * Math.PI) * 18;
      L.s = s1 + (ts - s1) * e; L.r = r1 + (tr - r1) * e; L.h = Math.sin(t * Math.PI) * 0.7;
      L.set();
    }, function () {
      L.btn.style.visibility = '';
      L.el.remove(); loose = null; printLayer.classList.remove('is-on'); dirty();
      try { L.btn.focus({ preventScroll: true }); } catch (e) {}
    });
  }
  printLayer.addEventListener('click', putBack);

  // ---------- light and shadows ----------
  var needs = false, queued = false;
  function dirty() { needs = true; if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; if (needs) draw(); }); } }

  function quadsOfBook() {
    if (!G || state === 'away') return [];
    if (!bookIsShut()) {
      // open: the spread lying flat, plus the exact outline of a board while it turns
      var flat = flatRects().map(function (r) { return [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]]; });
      return flat.concat(turningBoards());
    }
    var cb = coverBox(), ocx = (cb[0] + cb[1]) / 2, ocy = G.ph / 2;
    var a = pose.r * Math.PI / 180, c = Math.cos(a) * pose.k, sn = Math.sin(a) * pose.k;
    return [[[cb[0], 0], [cb[1], 0], [cb[1], G.ph], [cb[0], G.ph]].map(function (p) {
      var dx = p[0] - ocx, dy = p[1] - ocy;
      return [G.left + ocx + pose.x + dx * c - dy * sn, G.top + ocy + pose.y + dx * sn + dy * c];
    })];
  }  function quadOfLoose() {
    if (!loose) return null;
    var W = loose.W * loose.s, H = loose.H * loose.s, a = loose.r * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]].map(function (p) {
      return [loose.x + p[0] * c - p[1] * s, loose.y + p[0] * s + p[1] * c];
    });
  }
  function path(ctx, q, dx, dy) {
    ctx.beginPath();
    q.forEach(function (p, i) { if (i) ctx.lineTo(p[0] + dx, p[1] + dy); else ctx.moveTo(p[0] + dx, p[1] + dy); });
    ctx.closePath();
  }
  // sunlight comes from the upper left: shadows fall to the right and a little down
  var SUN = { x: 0.9, y: 0.45 };

  function drawShadow(cv, items) {
    var ctx = cv.getContext('2d'), dpr = cv._dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!items.length) return;
    // sun shadow, kept only where the sun reaches the marble
    var off = cv._off || (cv._off = document.createElement('canvas'));
    off.width = cv.width; off.height = cv.height;
    var o = off.getContext('2d');
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    items.forEach(function (it) {
      var d = 3 + it.h * 46;
      o.filter = 'blur(' + (2.5 + it.h * 16).toFixed(1) + 'px)';
      o.fillStyle = 'rgba(46, 28, 12,' + (0.5 - it.h * 0.18).toFixed(3) + ')';
      path(o, it.q, SUN.x * d, SUN.y * d);
      o.fill();
    });
    o.filter = 'none';
    if (IMG.alpha) {
      o.globalCompositeOperation = 'destination-in';
      o.drawImage(IMG.alpha, G.ox, G.oy, G.s, G.s);
      o.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(off, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // soft contact shadow everywhere (also in the shade)
    items.forEach(function (it) {
      ctx.filter = 'blur(' + (1.5 + it.h * 10).toFixed(1) + 'px)';
      ctx.fillStyle = 'rgba(30, 18, 8,' + (0.34 - it.h * 0.22).toFixed(3) + ')';
      path(ctx, it.q, 0.6 + it.h * 6, 1.2 + it.h * 10);
      ctx.fill();
    });
    ctx.filter = 'none';
  }

  function drawLightOn(cv, quads, img, alpha, base) {
    var ctx = cv.getContext('2d'), dpr = cv._dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!img) return;
    if (!quads.length) return;
    // one clip for all the lit areas, so overlapping pages are not lit twice
    ctx.save();
    ctx.beginPath();
    quads.forEach(function (q) { q.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath(); });
    ctx.clip('nonzero');
    if (base) { ctx.fillStyle = base; ctx.fillRect(0, 0, G.vw, G.vh); }
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, G.ox, G.oy, G.s, G.s);
    ctx.restore();
  }

  function draw() {
    needs = false;
    if (!G) return;
    if (!bookIsShut()) placeEdges();
    var bqs = quadsOfBook(), lq = quadOfLoose();
    drawShadow(cvShadow, bqs.map(function (q) { return { q: q, h: pose.h }; }));
    drawShadow(cvPShadow, lq ? [{ q: lq, h: loose.h }] : []);
    var lit = bookIsShut() ? bqs.slice() : [];   // open: the light is on the pages themselves
    if (lq) lit.push(lq);
    // shade: keep the text readable in the shadow bands (the shade is lifted to about 70%)
    drawLightOn(cvLight, lit, IMG.light, 0.74, '#ffffff');
    drawLightOn(cvGlow, lit, IMG.glow, 0.16, null);
  }

  // ---------- input ----------
  catcher.addEventListener('click', function () { openBook(); });
  $('ctl-prev').addEventListener('click', function () { if (state === 'open') flip.flipPrev('bottom'); });
  $('ctl-next').addEventListener('click', function () { if (state === 'open') flip.flipNext('bottom'); });
  $('ctl-contents').addEventListener('click', function () { if (state === 'open') flip.flip(2); });
  $('ctl-close').addEventListener('click', closeBook);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && loose) { putBack(); return; }
    if (state === 'closed' && (e.key === 'Enter' || e.key === ' ') && document.activeElement === catcher) return;
    if (state !== 'open' || loose) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); flip.flipNext('bottom'); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); flip.flipPrev('bottom'); }
  });

  var rt = null;
  function relayout() {
      if (!G) return;
      var was = flip ? flip.getCurrentPageIndex() : 0;
      var oldPortrait = G.portrait;
      layout();
      initFlip(state === 'open' ? was : 0);
      if (state === 'closed' || state === 'arriving') { var e = restClosed(); pose.x = e.x; pose.y = e.y; pose.r = e.r; pose.k = e.k; }
      applyPose();
  }
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(relayout, 180); });

  // ---------- embedded in the house (index.html opens this page in a frame over the kitchen) ----------
  var EMBED = /[?&]embed=1/.test(location.search) && window.parent !== window;
  var HOUSE = null;   // where the house draws the counter frame, when we sit on top of it
  var toHouse = function (type) { try { window.parent.postMessage({ source: 'counter-book', type: type }, location.origin); } catch (e) {} };
  var startWanted = !EMBED, armed = null, startProject = null;
  if (EMBED) {
    document.documentElement.classList.add('embedded');
    var back = document.querySelector('.back-link');
    if (back) back.addEventListener('click', function (e) { e.preventDefault(); toHouse('close'); });
    window.addEventListener('message', function (e) {
      if (e.origin !== location.origin || !e.data || e.data.source !== 'house') return;
      if (e.data.type === 'geom') {
        // the house shows the walk's last frame behind us: use it as the counter
        HOUSE = e.data.rect;
        document.documentElement.classList.add('on-house');
        relayout();
      }
      if (e.data.type === 'start') { startWanted = true; startProject = e.data.project || null; if (armed) { var a = armed; armed = null; a(); } }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || loose) return;
      if (state === 'open') { closeBook(); return; }
      if (state === 'closed' || state === 'away') toHouse('close');
    });
  }

  // ---------- go ----------
  function start() {
    layout();
    // show the counter only once its render has arrived, so the glasses and jars never float on nothing
    var counter = document.querySelector('.counter');
    var scene = document.getElementById('scene');
    scene.style.opacity = '0';
    scene.style.transition = 'opacity .5s ease';
    initFlip(0);
    var e = restClosed();
    pose = { x: e.x, y: -(G.top + G.ph * 1.2), r: 21, h: 1, k: e.k };
    applyPose();
    // once the counter has arrived: show it, then slide the book in. Embedded, wait for the house
    // to say the walk to the counter has finished.
    var go = function () {
      var run = function () {
        scene.style.opacity = '1';
        if (startProject && openAt(startProject)) {
          try { $('ctl-next').focus({ preventScroll: true }); } catch (er) {}
          return;
        }
        setTimeout(function () { arrive(); try { catcher.focus({ preventScroll: true }); } catch (er) {} }, 450);
      };
      if (startWanted) run(); else armed = run;
      if (EMBED) toHouse('ready');
    };
    if (counter.complete && counter.naturalWidth) go(); else { counter.addEventListener('load', go, { once: true }); counter.addEventListener('error', go, { once: true }); }
  }
  // load every face the pages use before measuring them (the caption font is otherwise only fetched on first use)
  if (document.fonts && document.fonts.load) {
    var faces = ['16px Montserrat', '500 16px Montserrat', '32px "GFS Didot"', '500 21px Caveat'];
    var go = false, once = function () { if (!go) { go = true; start(); } };
    Promise.all(faces.map(function (f) { return document.fonts.load(f).catch(function () {}); })).then(once, once);
    setTimeout(once, 2500);   // never wait forever on a slow font
  } else window.addEventListener('load', start);
})();
