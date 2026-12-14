/* Early runtime polyfills for Android TV browsers and older Chromium WebViews (61+) */
(function () {
  var g = typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this;
  if (!g) return;

  if (typeof g.globalThis === 'undefined') {
    try {
      g.globalThis = g;
    } catch (_) {}
  }

  if (typeof Promise !== 'undefined' && typeof Promise.withResolvers !== 'function') {
    Promise.withResolvers = function () {
      var resolve, reject;
      var promise = new Promise(function (res, rej) {
        resolve = res;
        reject = rej;
      });
      return { promise: promise, resolve: resolve, reject: reject };
    };
  }

  // Safe crypto.randomUUID polyfill for Chromium < 92 / insecure contexts
  (function ensureRandomUUID() {
    function uuidv4Fallback() {
      var cryptoObj = g.crypto || g.msCrypto;
      if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
        var bytes = new Uint8Array(16);
        cryptoObj.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        var hex = '';
        for (var i = 0; i < bytes.length; i++) {
          var h = bytes[i].toString(16);
          hex += h.length === 1 ? '0' + h : h;
          if (i === 3 || i === 5 || i === 7 || i === 9) hex += '-';
        }
        return hex;
      }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        var r = (Math.random() * 16) | 0;
        var v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
    }

    try {
      if (!g.crypto) {
        g.crypto = { randomUUID: uuidv4Fallback };
        return;
      }
      if (typeof g.crypto.randomUUID !== 'function') {
        try {
          g.crypto.randomUUID = uuidv4Fallback;
        } catch (_) {
          Object.defineProperty(g.crypto, 'randomUUID', {
            value: uuidv4Fallback,
            configurable: true,
            writable: true,
          });
        }
      }
    } catch (_) {}
  })();

  if (typeof Array.prototype.at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
      value: function (n) {
        var len = this.length >>> 0;
        var idx = Math.trunc ? Math.trunc(n) : parseInt(n, 10) || 0;
        if (isNaN(idx)) idx = 0;
        if (idx < 0) idx += len;
        if (idx < 0 || idx >= len) return undefined;
        return this[idx];
      },
      writable: true,
      configurable: true,
    });
  }

  if (typeof String.prototype.at !== 'function') {
    Object.defineProperty(String.prototype, 'at', {
      value: function (n) {
        var str = String(this);
        var idx = Math.trunc ? Math.trunc(n) : parseInt(n, 10) || 0;
        if (isNaN(idx)) idx = 0;
        if (idx < 0) idx += str.length;
        if (idx < 0 || idx >= str.length) return undefined;
        return str.charAt(idx);
      },
      writable: true,
      configurable: true,
    });
  }

  if (typeof String.prototype.replaceAll !== 'function') {
    Object.defineProperty(String.prototype, 'replaceAll', {
      value: function (search, replacement) {
        var str = String(this);
        if (search instanceof RegExp) {
          if (!search.global) {
            throw new TypeError('String.prototype.replaceAll called with a non-global RegExp argument');
          }
          return str.replace(search, replacement);
        }
        var target = String(search);
        if (typeof replacement === 'function') {
          if (target === '') {
            var out = replacement('', 0, str);
            for (var i = 0; i < str.length; i++) {
              out += str.charAt(i) + replacement('', i + 1, str);
            }
            return out;
          }
          var parts = str.split(target);
          var result = '';
          var offset = 0;
          for (var j = 0; j < parts.length; j++) {
            result += parts[j];
            offset += parts[j].length;
            if (j < parts.length - 1) {
              result += replacement(target, offset, str);
              offset += target.length;
            }
          }
          return result;
        }
        return str.split(target).join(String(replacement));
      },
      writable: true,
      configurable: true,
    });
  }

  if (typeof Object.hasOwn !== 'function') {
    Object.hasOwn = function (obj, prop) {
      if (obj === null || obj === undefined) {
        throw new TypeError('Cannot convert undefined or null to object');
      }
      return Object.prototype.hasOwnProperty.call(Object(obj), prop);
    };
  }

  if (typeof g.structuredClone !== 'function') {
    g.structuredClone = function (value) {
      var seen = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
      function clone(val) {
        if (val === null || typeof val !== 'object') return val;
        if (val instanceof Date) return new Date(val.getTime());
        if (val instanceof RegExp) return new RegExp(val.source, val.flags);
        if (seen && seen.has(val)) return seen.get(val);
        if (Array.isArray(val)) {
          var arr = new Array(val.length);
          if (seen) seen.set(val, arr);
          for (var i = 0; i < val.length; i++) arr[i] = clone(val[i]);
          return arr;
        }
        if (typeof Set !== 'undefined' && val instanceof Set) {
          var s = new Set();
          if (seen) seen.set(val, s);
          val.forEach(function (v) { s.add(clone(v)); });
          return s;
        }
        if (typeof Map !== 'undefined' && val instanceof Map) {
          var m = new Map();
          if (seen) seen.set(val, m);
          val.forEach(function (v, k) { m.set(clone(k), clone(v)); });
          return m;
        }
        var copy = {};
        if (seen) seen.set(val, copy);
        var keys = Object.keys(val);
        for (var j = 0; j < keys.length; j++) {
          copy[keys[j]] = clone(val[keys[j]]);
        }
        return copy;
      }
      return clone(value);
    };
  }

  if (typeof g.ResizeObserver === 'undefined') {
    g.ResizeObserver = function () {};
    g.ResizeObserver.prototype.observe = function () {};
    g.ResizeObserver.prototype.unobserve = function () {};
    g.ResizeObserver.prototype.disconnect = function () {};
  }

  if (typeof g.IntersectionObserver === 'undefined') {
    g.IntersectionObserver = function () {};
    g.IntersectionObserver.prototype.observe = function () {};
    g.IntersectionObserver.prototype.unobserve = function () {};
    g.IntersectionObserver.prototype.disconnect = function () {};
    g.IntersectionObserver.prototype.takeRecords = function () {
      return [];
    };
  }
})();
