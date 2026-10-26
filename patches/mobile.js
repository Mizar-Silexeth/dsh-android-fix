/* ===================================================================
 * 老 WebView 兼容补丁（Chrome 114 缺的 ES 新 API 一次性补齐）
 *
 * 背景：本机 WebView 是 huawei.webview 114.0.5.302，而 DSH 前端（0.2.x 内核）
 * 大量使用 Chrome 116+ / 119+ / 121+ 的 API。缺一个就会打穿一条链路：
 *   · AbortSignal.any（116）→ openWorkspace 直接抛 ⇒ 「添加工作区」弹窗空白、打不开
 *   · Promise.withResolvers（119）→ Remote 事件流建链失败 ⇒ 消息发出去后永远收不到回复
 *   · Iterator.prototype（122）→ 插件顶层 ReferenceError ⇒ 整个前端白页
 * 换 WebView 不可行（com.android.chrome 152 被华为 ROM 判 Incorrect signature）。
 * 因此在本文件（body 末尾、早于所有 module 脚本）按规范补齐。
 * =================================================================== */

/** AbortSignal.any —— Chrome 116+；任一源中止即中止，reason 取第一个。 */
(function () {
  if (typeof AbortSignal === 'undefined' || typeof AbortSignal.any === 'function') return;
  AbortSignal.any = function (signals) {
    if (signals === null || signals === undefined || typeof signals[Symbol.iterator] !== 'function')
      throw new TypeError("Failed to execute 'any' on 'AbortSignal': The provided value cannot be converted to a sequence.");
    var list = [], i, s;
    for (i = 0; i < signals.length; i++) {
      s = signals[i];
      if (!s || typeof s.aborted !== 'boolean')
        throw new TypeError("Failed to execute 'any' on 'AbortSignal': Failed to convert value to 'AbortSignal'.");
      list.push(s);
    }
    var c = new AbortController();
    for (i = 0; i < list.length; i++)
      if (list[i].aborted) { c.abort(list[i].reason); return c.signal; }
    var cleans = [];
    function detach() { while (cleans.length) { try { cleans.pop()(); } catch (e) {} } }
    function bind(sig) {
      var onAbort = function () { detach(); c.abort(sig.reason); };
      sig.addEventListener('abort', onAbort, { once: true });
      cleans.push(function () { sig.removeEventListener('abort', onAbort); });
    }
    for (i = 0; i < list.length; i++) bind(list[i]);
    return c.signal;
  };
})();

/** Promise.withResolvers —— Chrome 119+；Remote 事件流建链必需。 */
(function () {
  if (typeof Promise === 'undefined' || typeof Promise.withResolvers === 'function') return;
  Promise.withResolvers = function () {
    var resolve, reject;
    var promise = new Promise(function (res, rej) { resolve = res; reject = rej; });
    return { promise: promise, resolve: resolve, reject: reject };
  };
})();

/** Object.groupBy —— Chrome 117+。 */
(function () {
  if (typeof Object === 'undefined' || typeof Object.groupBy === 'function') return;
  Object.groupBy = function (items, key) {
    if (items === null || items === undefined) throw new TypeError('Object.groupBy requires an iterable');
    var out = Object.create(null), i = 0, it;
    for (it of items) {
      var k = String(typeof key === 'function' ? key(it, i++) : it[key]);
      if (!Object.prototype.hasOwnProperty.call(out, k)) {
        Object.defineProperty(out, k, { value: [], writable: true, enumerable: true, configurable: true });
      }
      out[k].push(it);
    }
    return out;
  };
})();

/** Map.groupBy —— Chrome 117+。 */
(function () {
  if (typeof Map === 'undefined' || typeof Map.groupBy === 'function') return;
  Map.groupBy = function (items, key) {
    if (items === null || items === undefined) throw new TypeError('Map.groupBy requires an iterable');
    var out = new Map(), i = 0, it;
    for (it of items) {
      var k = typeof key === 'function' ? key(it, i++) : it[key];
      var bucket = out.get(k);
      if (bucket === undefined) { bucket = []; out.set(k, bucket); }
      bucket.push(it);
    }
    return out;
  };
})();

/** Array.fromAsync —— Chrome 121+。 */
(function () {
  if (typeof Array === 'undefined' || typeof Array.fromAsync === 'function') return;
  Array.fromAsync = function (items, mapFn, thisArg) {
    return new Promise(function (resolve, reject) {
      var out = [], index = 0;
      function step(it) {
        if (it.done) { resolve(out); return; }
        Promise.resolve(it.value).then(function (v) {
          out.push(mapFn ? mapFn.call(thisArg, v, index++) : v);
          return iter.next();
        }).then(step).catch(reject);
      }
      var iter;
      try {
        iter = items[Symbol.asyncIterator] ? items[Symbol.asyncIterator]() : items[Symbol.iterator]();
      } catch (e) { reject(e); return; }
      Promise.resolve(it_wrap(iter)).then(step).catch(reject);
      function it_wrap(i2) { return i2.next(); }
    });
  };
})();

/** Iterator.prototype 的常用方法（Chrome 122+）：map/filter/take/drop/flatMap/toArray/reduce/forEach/some/every/find。 */
(function () {
  var iterProto = null;
  try {
    if (typeof Symbol !== 'undefined' && Symbol.iterator)
      iterProto = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
  } catch (e) { iterProto = null; }
  if (!iterProto) return;

  function gen(fn) {
    return function () {
      var self = this;
      var iterator = typeof fn === 'function' ? fn.call(this, self) : null;
      return iterator;
    };
  }
  function define(name, fn) {
    if (typeof iterProto[name] === 'function') return;
    Object.defineProperty(iterProto, name, { value: fn, writable: true, configurable: true });
  }

  define('map', function (fn) {
    var self = this, result = [];
    for (var step, i = 0; !(step = self.next()).done; i++) result.push(fn(step.value, i));
    return result[Symbol.iterator]();
  });
  define('filter', function (fn) {
    var self = this, result = [];
    for (var step, i = 0; !(step = self.next()).done; i++) if (fn(step.value, i)) result.push(step.value);
    return result[Symbol.iterator]();
  });
  define('take', function (n) {
    var self = this, result = [];
    for (var step, i = 0; i < n && !(step = self.next()).done; i++) result.push(step.value);
    return result[Symbol.iterator]();
  });
  define('drop', function (n) {
    var self = this, result = [], i = 0, step;
    while (!(step = self.next()).done) { if (i++ >= n) result.push(step.value); }
    return result[Symbol.iterator]();
  });
  define('flatMap', function (fn) {
    var self = this, result = [], i = 0, step;
    while (!(step = self.next()).done) {
      var mapped = fn(step.value, i++);
      var inner = mapped && mapped[Symbol.iterator] ? mapped : [mapped];
      for (var s2; !(s2 = inner.next()).done;) result.push(s2.value);
    }
    return result[Symbol.iterator]();
  });
  define('toArray', function () {
    var result = [];
    for (var step; !(step = this.next()).done;) result.push(step.value);
    return result;
  });
  define('reduce', function (fn, init) {
    var step, acc = init, has = arguments.length > 1;
    while (!(step = this.next()).done) {
      if (!has) { acc = step.value; has = true; continue; }
      acc = fn(acc, step.value);
    }
    if (!has) throw new TypeError('Reduce of empty iterator with no initial value');
    return acc;
  });
  define('forEach', function (fn) {
    for (var step, i = 0; !(step = this.next()).done; i++) fn(step.value, i);
  });
  define('some', function (fn) {
    for (var step, i = 0; !(step = this.next()).done; i++) if (fn(step.value, i)) return true;
    return false;
  });
  define('every', function (fn) {
    for (var step, i = 0; !(step = this.next()).done; i++) if (!fn(step.value, i)) return false;
    return true;
  });
  define('find', function (fn) {
    for (var step, i = 0; !(step = this.next()).done; i++) if (fn(step.value, i)) return step.value;
    return undefined;
  });
  // join：DSH 的 sidebar-documentpreview 顶层就调用它，缺了会整页白屏。
  define('join', function (sep) {
    sep = (sep === undefined) ? ',' : String(sep);
    var out = '', first = true, step;
    while (!(step = this.next()).done) {
      if (!first) out += sep;
      first = false;
      var v = step.value;
      out += (v === null || v === undefined) ? '' : String(v);
    }
    return out;
  });
})();

/**
 * v1.13 新增：Iterator Helpers polyfill。
 * 背景：@deepseek-ai/dsh-client-ui-sidebar-documentpreview 的 client.js 顶层有
 *   "function"!=typeof Iterator.prototype.join&&(Iterator.prototype.join=...)
 * 而 Iterator 是 ES2025（Chrome/WebView 122+ 才有）。老 WebView 上 Iterator 未定义
 * → 这一行直接 ReferenceError → 整个插件 import 失败 → 前端白页显示“Failed to load plugins”。
 * （用户反馈的 GitHub 最新版 bug；在 WebView ≥122 的设备上不复现。）
 * 位置：mobile.js 是 body 末尾的普通脚本，早于所有 module 脚本执行 —— 时机正确。
 * 只补全树实际用到的 Iterator.prototype.join（已扫描：仅此一处用法）。
 */
(function () {
  // 真实 %IteratorPrototype%（数组/字符串/Map/Set/生成器迭代器都继承它）
  var iterProto = null;
  try {
    if (typeof Symbol !== 'undefined' && Symbol.iterator) {
      iterProto = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
    }
  } catch (e) { iterProto = null; }

  function joinImpl(sep) {
    sep = (sep === undefined) ? ',' : String(sep);
    if (this == null || typeof this.next !== 'function') {
      throw new TypeError('Iterator.prototype.join called on incompatible receiver');
    }
    var out = '', first = true, step;
    while (!(step = this.next()).done) {
      if (!first) out += sep;
      first = false;
      var v = step.value;
      out += (v === null || v === undefined) ? '' : String(v);   // 与规范一致：null/undefined 当作空串
    }
    return out;
  }

  if (iterProto && typeof iterProto.join !== 'function') iterProto.join = joinImpl;

  // 老 WebView 没有全局 Iterator：补一个占位，让 `typeof Iterator.prototype.join` 不抛
  if (typeof window.Iterator === 'undefined') {
    var It = function Iterator() { throw new TypeError('Iterator is not constructible'); };
    if (iterProto) { It.prototype = iterProto; } else { It.prototype.join = joinImpl; }
    window.Iterator = It;
  } else if (window.Iterator.prototype && typeof window.Iterator.prototype.join !== 'function') {
    window.Iterator.prototype.join = joinImpl;
  }
})();

/**
 * 移动端软键盘适配 v0.6（对应 APK v1.19.8）
 * v0.2（历史）：VisualViewport + translateY 方案，竖屏横屏通用，
 *   rAF 节流 + 异常保护，暴露 --kb-height 供 CSS 使用。
 * v0.3 新增（v1.3.1）：键盘防自动聚焦 —— 用 pointerdown 位置判断焦点来源，
 *   切换话题/新会话自动聚焦输入框时立即 blur（不弹键盘），
 *   只有用户真的点击输入框才弹键盘。
 * v0.6（2026-10-17）：判据补全（见 shouldKeepFocus）——修「终端页键盘弹一下就掉」：
 *   焦点元素被落点元素包住（xterm 隐藏 textarea）也认；0×0 隐藏输入框显式例外；
 *   判定窗口 800ms → 1200ms。原意不变：程序化自动聚焦照样 blur。
 * 注：窄屏侧栏改造（三条杠 + 浮层）在核心源码 dsh-client-ui-layout，不在此文件。
 */
(function () {
  if (!window.visualViewport) return;
  var vv = window.visualViewport;
  var app = document.getElementById('root') || document.body;
  var lastKb = 0;
  var rafId = 0;
  var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };

  function computeKb() {
    // 键盘高度 ≈ 布局视口高度 - 视觉视口高度 - 视觉视口顶部偏移
    var kb = window.innerHeight - vv.height - vv.offsetTop;
    return Math.max(0, Math.round(kb));
  }

  function apply() {
    var kb = computeKb();
    if (Math.abs(kb - lastKb) < 6) return;
    lastKb = kb;
    document.documentElement.style.setProperty('--kb-height', kb + 'px');
    if (!app) return;
    if (kb > 120) {
      // 键盘弹出：把 App 容器向上平移，露出底部输入栏
      app.style.transform = 'translateY(' + (-kb) + 'px)';
      app.style.transition = 'transform 0.12s ease-out';
      document.documentElement.classList.add('kb-open');
    } else {
      // 键盘收起：恢复原位
      app.style.transform = '';
      app.style.transition = 'transform 0.12s ease-out';
      document.documentElement.classList.remove('kb-open');
    }
  }

  function schedule() {
    if (rafId) return;
    rafId = raf(function () {
      rafId = 0;
      apply();
    });
  }

  vv.addEventListener('resize', schedule);
  vv.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', function () {
    // 旋转后等布局稳定再算一次
    setTimeout(schedule, 200);
  });
  // 记录用户最后一次真实点击（pointerdown）位置与落点元素，用于区分
  // 「用户主动点击输入框」与「程序化聚焦」（如切换新话题后输入框自动 focus）
  var lastPointer = null;
  document.addEventListener('pointerdown', function (e) {
    lastPointer = { x: e.clientX, y: e.clientY, t: Date.now(), target: e.target };
  }, true);
  // 判定窗口：pointerdown → focusin 的正常间隔在手机上远小于 1s（慢机 + 布局重排最坏也就几百 ms）
  var TAP_WINDOW_MS = 1200;

  function isInputLike(t) {
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  /**
   * 该保留这次焦点吗（=用户真的要在这里打字）？
   *
   * v0.6（2026-10-17）：**终端页键盘弹一下就掉**的根因修复。
   *   现象：点终端画面，输入法刚弹出来立刻被顶掉；只有手动点聊天输入栏才正常。
   *   根因：xterm 的输入框是隐藏的 `textarea.xterm-helper-textarea`（CSS `left:-9999em;
   *     width:0; height:0`），只在 mousedown / _syncTextArea() 时才挪到光标格子上。
   *     用户点终端画面 → xterm 程序化 focus() 这个 textarea → focusin 触发时它的矩形
   *     要么在屏幕外、要么刚被挪动，旧的「坐标必须落在元素矩形内」判据必然不成立
   *     → 被本补丁当成「程序化自动聚焦」立刻 blur() → 键盘被顶掉。
   *   修法（两处都补，原意不变）：
   *     ① 落点元素**包含**被聚焦元素 → 也认（点的是终端的画面容器，xterm 聚焦它内部的 textarea）；
   *     ② xterm helper textarea 显式例外（它天生 0×0，坐标判据对它永远无效）。
   *   ⚠ 与模型选择器那次（role="searchbox"）是同一类坑的第 2 例：
   *     凡是「程序化聚焦到 0 尺寸/隐藏输入元素」的组件，都必须走例外。
   */
  function shouldKeepFocus(t) {
    if (!lastPointer) return false;
    if (Date.now() - lastPointer.t > TAP_WINDOW_MS) return false;
    var tapped = lastPointer.target;
    // ① 等价于「点在了这个元素上」
    if (tapped === t) return true;
    // ② 落点元素把被聚焦元素包在里面（终端：画面容器 → xterm 隐藏 textarea）
    try { if (tapped && tapped.contains && tapped.contains(t)) return true; } catch (err) {}
    // ③ xterm 的隐藏输入框：天生 0×0，矩形判据永远无效
    try { if (t.classList && t.classList.contains('xterm-helper-textarea')) return true; } catch (err2) {}
    // ④ 旧判据：点击坐标落在被聚焦元素的矩形内（对普通输入框仍然最准）
    var x = lastPointer.x, y = lastPointer.y;
    if (typeof x !== 'number' || typeof y !== 'number') return false;
    try {
      var r = t.getBoundingClientRect();
      return r.left <= x && x <= r.right && r.top <= y && y <= r.bottom;
    } catch (err3) { return false; }
  }

  document.addEventListener('focusin', function (e) {
    var t = e && e.target;
    if (!isInputLike(t)) return;
    // 例外（0.2.0 兼容补丁，issue #43/#51）：模型选择器的搜索框是程序化聚焦，
    // 但必须保留焦点，否则下拉菜单弹出瞬间被 blur 关闭（"闪一下就没"、键盘不弹）。
    if (t.getAttribute && t.getAttribute('role') === 'searchbox') {
      setTimeout(schedule, 150);
      return;
    }
    // 判断这次聚焦是否由用户直接点击产生（见 shouldKeepFocus 注释）
    if (!shouldKeepFocus(t)) {
      // 程序化聚焦（切换话题/新会话自动 focus）：立即失焦，避免键盘自动弹出
      setTimeout(function () {
        if (document.activeElement === t) t.blur();
      }, 0);
      return;
    }
    setTimeout(schedule, 150);
  });
  document.addEventListener('focusout', function (e) {
    if (isInputLike(e && e.target)) setTimeout(schedule, 150);
  });

  // 初始计算（等待首帧布局稳定）
  setTimeout(schedule, 100);
})();

// 注：插件按钮已改为核心实现（dsh-client-ui-cordis 注册到
// conversation.session.header.utilities，单一实例），由核心渲染；
// 位置用 mobile.css 的 position:fixed 挪到三条杠下方（不动 DOM，
// 保证 React 事件委托有效）。

/**
 * 手机端回车行为 v0.4——**回车换行，Ctrl/Cmd+回车 发送**
 *
 * 问题（用户反馈）：手机软键盘上按回车 = 直接把消息发出去，换不了行。
 * 成因：DSH 前端 composer 的键盘映射（dsh-client-ui-conversation 的
 *   registerComposerKeymap）对 Enter 命令只在 event.shiftKey === true 时
 *   放行给编辑器做换行，其余情况一律 handlers.submit()。实体键盘有 Shift，
 *   手机软键盘没有 —— 所以手机上永远触发不了换行。
 *
 * 做法：**不改内核代码**（保持 mobile-patch “只注入、不覆盖原生”的原则）。
 *   在 document 的捕获阶段拦下裸 Enter（仅限聊天输入栏 [data-composer-card]
 *   内、且不是输入法组词中），阻止默认行为与冒泡（=> Lexical 收不到“发送”），
 *   再补发一个 shiftKey=true 的合成 keydown：让编辑器走它自己本来就有的
 *   「Shift+Enter = 换行」路径（不自己拼 DOM / 不直接改 React 状态，
 *   避免受控组件状态脱节）。合成事件打 __dshSynthEnter 标记避免自拦截。
 *   万一 KeyboardEvent 不可用，退化用 execCommand('insertLineBreak')。
 *
 * 保留：Ctrl/Cmd + Enter 仍是原语义（发送/插队加速）；右下角发送按钮照常可用。
 */
(function () {
  var SYNTH_FLAG = '__dshSynthEnter';

  function inComposer(t) {
    try {
      // data-composer-card 是 composer 卡片的稳定标记（占位符 data-composer-placeholder
      // 只在草稿为空时存在，不能用来定位输入栏）
      return !!(t && t.closest && t.closest('[data-composer-card]'));
    } catch (e) { return false; }
  }

  document.addEventListener('keydown', function (e) {
    if (e[SYNTH_FLAG]) return;                                  // 自己补发的事件：放行
    if (e.key !== 'Enter' && e.keyCode !== 13) return;
    if (e.isComposing || e.keyCode === 229) return;              // 输入法组词中的回车：交给输入法
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return; // 组合键保持原语义
    var t = e.target;
    if (!t || !t.isContentEditable || !inComposer(t)) return;    // 只管聊天输入栏
    e.preventDefault();
    e.stopPropagation();                                        // 拦住 Lexical 的“回车即发送”
    try {
      var ev = new KeyboardEvent('keydown', {
        key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
        shiftKey: true, bubbles: true, cancelable: true
      });
      ev[SYNTH_FLAG] = true;
      t.dispatchEvent(ev);
    } catch (err) {
      try { document.execCommand('insertLineBreak'); } catch (e2) {}
    }
  }, true);
})();

/**
 * 禁止网页被双指缩放 v0.5
 *
 * 症状：**预览窗存在时**双指捏合会把整个对话页缩放；
 * 没有预览窗时又缩不动 —— 行为不一致，是 bug。
 *
 * 成因：DSH 的 index.html viewport 只写了 `width=device-width, initial-scale=1`，
 *   **没有** `user-scalable=no` / `maximum-scale`；而 WebView 侧的
 *   `setSupportZoom(false)` 在现代 WebView 上并不能可靠地禁掉 pinch-zoom
 *   （viewport 声明才是权威）。预览窗出现时 WebView 会重排，于是"有时能缩"被暴露出来。
 *
 * 做法（两层，都不改内核代码）：
 *   ① inject.sh 给 viewport 补 `maximum-scale=1.0, user-scalable=no`（权威手段）；
 *   ② 这里再兜一道：捕获阶段拦 ≥2 指的 touchmove / gesture*，preventDefault 掉，
 *      Chrome 就不会把它当翻页缩放。（touchmove 必须 passive:false 才拦得住）
 *
 * 注意：虚拟屏预览窗是**独立原生窗口**，不走网页事件 —— 它的双指缩放不受影响。
 */
(function () {
  function blockMulti(e) {
    if (e && e.touches && e.touches.length > 1 && e.cancelable) e.preventDefault();
  }
  document.addEventListener('touchmove', blockMulti, { passive: false, capture: true });
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (n) {
    document.addEventListener(n, function (e) { if (e && e.cancelable) e.preventDefault(); },
      { passive: false, capture: true });
  });
})();
