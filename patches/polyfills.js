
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
