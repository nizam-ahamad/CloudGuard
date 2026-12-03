import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:flutter_displaymode/flutter_displaymode.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import 'widgets/native_video_overlay.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Color(0xFF0A0A0A),
      statusBarIconBrightness: Brightness.light,
      statusBarBrightness: Brightness.dark,
      systemNavigationBarColor: Color(0xFF0A0A0A),
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const CloudGuardApp());
}

class CloudGuardApp extends StatelessWidget {
  const CloudGuardApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'CloudGuard',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF0A0A0A),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFF10B981),
          secondary: Color(0xFF6366F1),
          surface: Color(0xFF0A0A0A),
        ),
        useMaterial3: true,
      ),
      home: const CloudGuardWebShell(),
    );
  }
}

class _PickedFileEntry {
  const _PickedFileEntry({
    required this.name,
    required this.pathOrUri,
    required this.mimeType,
  });

  final String name;
  final String pathOrUri;
  final String? mimeType;
}

class CloudGuardWebShell extends StatefulWidget {
  const CloudGuardWebShell({super.key});

  @override
  State<CloudGuardWebShell> createState() => _CloudGuardWebShellState();
}

class _CloudGuardWebShellState extends State<CloudGuardWebShell> {
  static const Color _bgDark = Color(0xFF0A0A0A);
  static const Color _emerald = Color(0xFF10B981);
  static final Uri _initialUri = Uri.parse('https://cloudguard.site');
  static const MethodChannel _nativeThumbChannel =
      MethodChannel('site.cloudguard/native_thumb');
  static const MethodChannel _downloadsChannel =
      MethodChannel('site.cloudguard/downloads');

  /// Standard Chrome mobile User-Agent (without `; wv`) so Google Sign-In,
  /// Cloudflare Turnstile, and Cashfree checkout work natively.
  static const String _chromeMobileUserAgent =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

  static const String _webBridgeScriptTemplate = r'''
(function() {
  // --- 0. Anti-Overdraw & 120Hz Scroll Stylesheet + Toast Text Cleanup ---
  function ensurePerfStyle() {
    try {
      var targetHead = document.head || document.documentElement;
      if (!document.getElementById('cg-native-perf') && targetHead) {
        var perfStyle = document.createElement('style');
        perfStyle.id = 'cg-native-perf';
        perfStyle.textContent = [
          '* { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }',
          'img { content-visibility: auto; decoding: async; }',
          'html, body, .overflow-y-auto, .overflow-auto, [data-scroll-container] { -webkit-overflow-scrolling: touch; }'
        ].join('\n');
        targetHead.appendChild(perfStyle);
      }
    } catch (e) {}
  }

  function cleanBrowserPhraseInNode(textNode) {
    try {
      if (!textNode || textNode.nodeType !== 3) return;
      var val = textNode.nodeValue;
      if (val && /in browser/i.test(val)) {
        var cleaned = val.replace(/\s*in browser\b/gi, '');
        if (cleaned !== val) {
          textNode.nodeValue = cleaned;
        }
      }
    } catch (e) {}
  }

  function hideDuplicateDownloadToast(root) {
    try {
      var target = root && root.nodeType === 3 ? root.parentElement : root;
      if (!target) return;

      var candidates = [];
      if (typeof target.closest === 'function') {
        var directStatus = target.closest('[role="status"]');
        if (directStatus) candidates.push(directStatus);
        var directToastCard = target.closest('.pointer-events-auto');
        if (directToastCard) candidates.push(directToastCard);
      }
      if (typeof target.querySelectorAll === 'function') {
        var found = target.querySelectorAll('[role="status"], .pointer-events-auto');
        for (var i = 0; i < found.length; i++) {
          candidates.push(found[i]);
        }
      }

      for (var j = 0; j < candidates.length; j++) {
        var el = candidates[j];
        if (!el || el === document.body || el === document.documentElement) continue;
        if (el.hasAttribute && el.hasAttribute('data-rht-toaster')) continue;
        try {
          if (window.getComputedStyle(el).position === 'fixed') continue;
        } catch (e) {}

        var isStatus = el.getAttribute && el.getAttribute('role') === 'status';
        var parentIsFixed = false;
        try {
          parentIsFixed = !!(el.parentElement && window.getComputedStyle(el.parentElement).position === 'fixed');
        } catch (e) {}
        if (!isStatus && !parentIsFixed) continue;

        var text = (el.textContent || '').trim();
        if (text.length < 300 && /^\s*download started\s*:/i.test(text)) {
          var card = el.parentElement;
          var canHideParent =
            isStatus &&
            card &&
            card !== document.body &&
            card !== document.documentElement &&
            !card.hasAttribute('data-rht-toaster') &&
            window.getComputedStyle(card).position !== 'fixed' &&
            card.querySelectorAll('[role="status"]').length === 1;
          var targetContainer = canHideParent ? card : el;
          targetContainer.style.display = 'none';
        }
      }
    } catch (e) {}
  }

  function sanitizeToastTextNodes(root) {
    try {
      var startNode = root || document.body || document.documentElement;
      if (!startNode) return;
      if (startNode.nodeType === 3) {
        cleanBrowserPhraseInNode(startNode);
        hideDuplicateDownloadToast(startNode);
        return;
      }
      var walker = document.createTreeWalker(startNode, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        cleanBrowserPhraseInNode(node);
      }
      hideDuplicateDownloadToast(startNode);
    } catch (e) {}
  }

  function ensureDomObservers() {
    try {
      if (window.__cgDomObserversAttached || !document.documentElement) return;
      window.__cgDomObserversAttached = true;

      sanitizeToastTextNodes(document.body || document.documentElement);

      if (window.MutationObserver) {
        var domObserver = new MutationObserver(function(mutations) {
          for (var i = 0; i < mutations.length; i++) {
            var m = mutations[i];
            if (m.type === 'characterData') {
              cleanBrowserPhraseInNode(m.target);
              hideDuplicateDownloadToast(m.target);
              continue;
            }
            if (m.type === 'attributes' && m.target) {
              if (m.target.tagName === 'VIDEO' || m.target.tagName === 'SOURCE') {
                inspectVideosInTree(m.target);
              }
              continue;
            }
            var added = m.addedNodes;
            if (!added) continue;
            for (var j = 0; j < added.length; j++) {
              applyAsyncDecoding(added[j]);
              inspectVideosInTree(added[j]);
              sanitizeToastTextNodes(added[j]);
            }
          }
        });
        domObserver.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['src']
        });
      }
    } catch (e) {}
  }

  ensurePerfStyle();
  ensureDomObservers();
  if (typeof document.addEventListener === 'function' && !window.__cgDomReadyHooked) {
    window.__cgDomReadyHooked = true;
    document.addEventListener('DOMContentLoaded', function() {
      ensurePerfStyle();
      ensureDomObservers();
      sanitizeToastTextNodes(document.body || document.documentElement);
    });
  }

  if (window.__cgNativeInstalled) return;
  window.__cgNativeInstalled = true;

  // --- 0b. Native Print Bridge ---
  try {
    window.print = function() {
      if (window.CloudGuardPrint) {
        window.CloudGuardPrint.postMessage('print');
      }
    };
  } catch (e) {}

  // --- 1. Native Chunked HEIC Decoder Bridge via Worker.prototype.postMessage ---
  var blobStore = new Map();
  var heicWorkerBlobCache = new Map();
  var heicBufferInFlight = new Map();
  var pendingHeicWorkerRequests = new Map();
  var heicTransferSeq = 0;
  var prefetchedHeicIds = new Set();

  function computeHeicBufferSignature(uint8) {
    var len = uint8.length;
    var h1 = 0x811c9dc5;
    var h2 = 0x9e3779b1;
    var headEnd = Math.min(len, 4096);
    for (var i = 0; i < headEnd; i++) {
      h1 ^= uint8[i];
      h1 = Math.imul(h1, 0x01000193);
    }
    var midStart = Math.max(0, (len >>> 1) - 2048);
    var midEnd = Math.min(len, midStart + 4096);
    for (var j = midStart; j < midEnd; j++) {
      h2 ^= uint8[j];
      h2 = Math.imul(h2, 0x01000193);
    }
    var tailStart = Math.max(0, len - 4096);
    for (var k = tailStart; k < len; k++) {
      h1 ^= uint8[k];
      h1 = Math.imul(h1, 0x01000193);
    }
    var step = Math.max(1, len >>> 12);
    for (var s = 0; s < len; s += step) {
      h2 ^= uint8[s];
      h2 = Math.imul(h2, 0x01000193);
    }
    return 'buf_' + len + '_' + (h1 >>> 0).toString(16) + '_' + (h2 >>> 0).toString(16);
  }

  function uint8ToBase64Chunks(uint8) {
    var chunks = [];
    var CHUNK_BYTES = 307200; // 300 KB raw -> 409,600 chars (~400 KB base64)
    for (var offset = 0; offset < uint8.length; offset += CHUNK_BYTES) {
      var end = Math.min(offset + CHUNK_BYTES, uint8.length);
      var slice = uint8.subarray(offset, end);
      var parts = [];
      for (var i = 0; i < slice.length; i += 32768) {
        var sub = slice.subarray(i, Math.min(i + 32768, slice.length));
        parts.push(String.fromCharCode.apply(null, sub));
      }
      chunks.push(window.btoa(parts.join('')));
    }
    return chunks;
  }

  window.__cgHeicReceiveChunk = function(requestId, offset, totalBytes, b64Chunk) {
    try {
      var entry = pendingHeicWorkerRequests.get(requestId);
      if (!entry || !b64Chunk) return;
      var bin = window.atob(b64Chunk);
      var len = bin.length;
      var bytes = new Uint8Array(len);
      for (var i = 0; i < len; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      entry.chunks.push(bytes);
      entry.receivedBytes += len;
    } catch (e) {}
  };

  window.__cgHeicFinish = function(requestId, success, errorMessage) {
    try {
      var entry = pendingHeicWorkerRequests.get(requestId);
      if (!entry) return;
      pendingHeicWorkerRequests.delete(requestId);
      if (entry.timer) clearTimeout(entry.timer);

      if (!success || entry.chunks.length === 0) {
        entry.reject(new Error(errorMessage || 'Native HEIC chunk decode failed'));
        return;
      }

      var jpegBlob = new Blob(entry.chunks, { type: 'image/jpeg' });
      if (entry.cacheKey) {
        heicWorkerBlobCache.set(entry.cacheKey, jpegBlob);
      }
      entry.resolve(jpegBlob);
    } catch (e) {
      try {
        var fallback = pendingHeicWorkerRequests.get(requestId);
        if (fallback) {
          pendingHeicWorkerRequests.delete(requestId);
          if (fallback.timer) clearTimeout(fallback.timer);
          fallback.reject(e);
        }
      } catch (_) {}
    }
  };

  function decodeHeicBufferWithNative(rawBuffer) {
    var uint8;
    if (rawBuffer instanceof Uint8Array) {
      uint8 = rawBuffer;
    } else if (rawBuffer instanceof ArrayBuffer) {
      uint8 = new Uint8Array(rawBuffer);
    } else if (ArrayBuffer.isView(rawBuffer)) {
      uint8 = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
    } else {
      return Promise.reject(new Error('Unsupported HEIC buffer type'));
    }

    if (uint8.byteLength >= 4) {
      var isJpeg = uint8[0] === 0xFF && uint8[1] === 0xD8 && uint8[2] === 0xFF;
      var isPng = uint8[0] === 0x89 && uint8[1] === 0x50 && uint8[2] === 0x4E && uint8[3] === 0x47;
      if (isJpeg || isPng) {
        var passMime = isPng ? 'image/png' : 'image/jpeg';
        return Promise.resolve(new Blob([uint8], { type: passMime }));
      }
    }

    var cacheKey = computeHeicBufferSignature(uint8);
    if (heicWorkerBlobCache.has(cacheKey)) {
      return Promise.resolve(heicWorkerBlobCache.get(cacheKey));
    }
    if (heicBufferInFlight.has(cacheKey)) {
      return heicBufferInFlight.get(cacheKey);
    }
    if (!window.CloudGuardHeic) {
      return Promise.reject(new Error('CloudGuardHeic bridge unavailable'));
    }

    var jobPromise = new Promise(function(resolve, reject) {
      var seq = ++heicTransferSeq;
      var reqId = 'hq_' + seq + '_' + Date.now();
      var transferId = 'tr_' + seq + '_' + Date.now();
      var timer = setTimeout(function() {
        if (pendingHeicWorkerRequests.has(reqId)) {
          pendingHeicWorkerRequests.delete(reqId);
          reject(new Error('Native HEIC chunk decode timed out'));
        }
      }, 30000);

      pendingHeicWorkerRequests.set(reqId, {
        resolve: resolve,
        reject: reject,
        timer: timer,
        cacheKey: cacheKey,
        chunks: [],
        receivedBytes: 0
      });

      try {
        var b64Chunks = uint8ToBase64Chunks(uint8);
        for (var c = 0; c < b64Chunks.length; c++) {
          window.CloudGuardHeic.postMessage(JSON.stringify({
            op: 'appendChunk',
            transferId: transferId,
            base64Chunk: b64Chunks[c],
            reset: c === 0
          }));
        }
        window.CloudGuardHeic.postMessage(JSON.stringify({
          op: 'decode',
          requestId: reqId,
          transferId: transferId,
          cacheKey: cacheKey
        }));
      } catch (e) {
        clearTimeout(timer);
        pendingHeicWorkerRequests.delete(reqId);
        reject(e);
      }
    }).then(function(blob) {
      heicBufferInFlight.delete(cacheKey);
      return blob;
    }, function(err) {
      heicBufferInFlight.delete(cacheKey);
      throw err;
    });

    heicBufferInFlight.set(cacheKey, jobPromise);
    return jobPromise;
  }

  function deliverWorkerResult(workerInstance, payload) {
    var evt = { data: payload };
    if (typeof workerInstance.onmessage === 'function') {
      workerInstance.onmessage(evt);
    } else if (typeof workerInstance.dispatchEvent === 'function' && typeof MessageEvent === 'function') {
      workerInstance.dispatchEvent(new MessageEvent('message', evt));
    }
  }

  if (window.Worker && Worker.prototype && Worker.prototype.postMessage) {
    var origWorkerPost = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(msg) {
      try {
        if (msg && msg.type !== 'init' && msg.id !== undefined && window.CloudGuardHeic) {
          if (msg.blob instanceof Blob &&
              (msg.blob.type === 'image/jpeg' || msg.blob.type === 'image/png')) {
            var selfDirectWorker = this;
            var directId = msg.id;
            var directBlob = msg.blob;
            var directMime = msg.blob.type;
            setTimeout(function() {
              deliverWorkerResult(selfDirectWorker, {
                id: directId,
                success: true,
                blob: directBlob,
                mimeType: directMime
              });
            }, 0);
            return;
          }

          if (msg.buffer &&
              (msg.buffer instanceof ArrayBuffer || ArrayBuffer.isView(msg.buffer)) &&
              msg.buffer.byteLength >= 4) {
            var selfWorker = this;
            var taskId = msg.id;
            var rawCopy = msg.buffer instanceof ArrayBuffer
              ? new Uint8Array(msg.buffer)
              : new Uint8Array(msg.buffer.buffer, msg.buffer.byteOffset, msg.buffer.byteLength);

            decodeHeicBufferWithNative(rawCopy).then(function(jpegBlob) {
              deliverWorkerResult(selfWorker, {
                id: taskId,
                success: true,
                blob: jpegBlob,
                mimeType: jpegBlob.type || 'image/jpeg'
              });
            }).catch(function(err) {
              deliverWorkerResult(selfWorker, {
                id: taskId,
                success: false,
                error: (err && err.message) || 'Native HEIC decode failed'
              });
            });
            return;
          }
        }
      } catch (e) {}
      return origWorkerPost.apply(this, arguments);
    };
  }

  if (window.HTMLImageElement && HTMLImageElement.prototype) {
    try {
      var imgSrcDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      var imgCorsDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'crossOrigin');
      var origImgSetAttr = HTMLImageElement.prototype.setAttribute;

      HTMLImageElement.prototype.setAttribute = function(name, value) {
        if (String(name).toLowerCase() === 'crossorigin') {
          var curSrc = this.getAttribute('src') || this.src || '';
          if (curSrc.indexOf('blob:') === 0 || curSrc.indexOf('data:') === 0) {
            return;
          }
        }
        return origImgSetAttr.apply(this, arguments);
      };

      if (imgCorsDesc && imgCorsDesc.set) {
        Object.defineProperty(HTMLImageElement.prototype, 'crossOrigin', {
          configurable: true,
          get: imgCorsDesc.get,
          set: function(val) {
            var curSrc = this.getAttribute('src') || this.src || '';
            if (curSrc.indexOf('blob:') === 0 || curSrc.indexOf('data:') === 0) {
              this.removeAttribute('crossorigin');
              return;
            }
            imgCorsDesc.set.call(this, val);
          }
        });
      }

      if (imgSrcDesc && imgSrcDesc.set) {
        Object.defineProperty(HTMLImageElement.prototype, 'src', {
          configurable: true,
          get: imgSrcDesc.get,
          set: function(val) {
            if (typeof val === 'string' && (val.indexOf('blob:') === 0 || val.indexOf('data:') === 0)) {
              this.removeAttribute('crossorigin');
            }
            imgSrcDesc.set.call(this, val);
          }
        });
      }
    } catch (e) {}
  }

  // --- 2. Async Image Decoding & Native Video Routing ---
  function applyAsyncDecoding(root) {
    try {
      if (!root) return;
      if (root.tagName === 'IMG') {
        root.decoding = 'async';
        return;
      }
      if (typeof root.querySelectorAll === 'function') {
        var imgs = root.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          imgs[i].decoding = 'async';
        }
      }
    } catch (e) {}
  }

  var lastForwardedVideoUrl = '';
  var lastForwardedVideoAt = 0;

  function resolveVideoTitle(video, src) {
    try {
      var explicitTitle =
        video.getAttribute('data-title') ||
        video.getAttribute('title') ||
        video.getAttribute('aria-label');
      if (explicitTitle && explicitTitle.trim()) {
        return explicitTitle.trim();
      }
      var modal = video.closest && video.closest('[role="dialog"], .fixed');
      if (modal) {
        var heading = modal.querySelector('h1, h2, h3, [title]');
        if (heading) {
          var t = heading.getAttribute('title') || heading.textContent;
          if (t && t.trim()) return t.trim();
        }
      }
      var parsed = new URL(src, window.location.href);
      var nameParam = parsed.searchParams.get('name');
      if (nameParam && nameParam.trim()) {
        return nameParam.trim();
      }
      var remoteParam = parsed.searchParams.get('url');
      if (remoteParam) {
        var remoteParsed = new URL(remoteParam);
        var rSegs = remoteParsed.pathname.split('/').filter(Boolean);
        if (rSegs.length > 0) return decodeURIComponent(rSegs[rSegs.length - 1]);
      }
      var segs = parsed.pathname.split('/').filter(Boolean);
      if (segs.length > 0) {
        return decodeURIComponent(segs[segs.length - 1]);
      }
    } catch (e) {}
    return 'CloudGuard Video';
  }

  function forwardVideoUrlToNative(videoEl, rawSrc) {
    try {
      if (!window.CloudGuardVideo) return false;
      if (typeof rawSrc !== 'string') return false;
      var trimmed = rawSrc.trim();
      if (trimmed.indexOf('http://') !== 0 && trimmed.indexOf('https://') !== 0) {
        return false;
      }

      var now = Date.now();
      if (trimmed === lastForwardedVideoUrl && (now - lastForwardedVideoAt) < 1500) {
        return true;
      }
      lastForwardedVideoUrl = trimmed;
      lastForwardedVideoAt = now;

      var title = resolveVideoTitle(videoEl, trimmed);
      window.CloudGuardVideo.postMessage(JSON.stringify({
        url: trimmed,
        title: title
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function routeVideoToNative(video) {
    try {
      if (!video || !window.CloudGuardVideo) return;
      var ownerVideo = video.tagName === 'SOURCE'
        ? (video.closest ? video.closest('video') : video.parentElement) || video
        : video;
      var src = ownerVideo.currentSrc || ownerVideo.getAttribute('src') || ownerVideo.src || '';
      if ((!src || (src.indexOf('http://') !== 0 && src.indexOf('https://') !== 0)) && video.tagName === 'SOURCE') {
        src = video.getAttribute('src') || video.src || '';
      }
      if (!src || (src.indexOf('http://') !== 0 && src.indexOf('https://') !== 0)) {
        return;
      }

      if (typeof ownerVideo.pause === 'function') {
        ownerVideo.pause();
      }
      if (typeof ownerVideo.removeAttribute === 'function') {
        ownerVideo.removeAttribute('src');
      }
      if (video.tagName === 'SOURCE' && typeof video.removeAttribute === 'function') {
        video.removeAttribute('src');
      }

      forwardVideoUrlToNative(ownerVideo, src);
    } catch (e) {}
  }

  // Intercept HTMLVideoElement and HTMLSourceElement src before Chromium opens network streams / MediaCodec.
  (function installPreAllocVideoHooks() {
    try {
      var origRemoveAttr = Element.prototype.removeAttribute;

      function hookMediaProto(proto, isSourceElement) {
        if (!proto || proto.__cgVideoHookInstalled) return;
        proto.__cgVideoHookInstalled = true;

        var srcDesc = Object.getOwnPropertyDescriptor(proto, 'src');
        var origSetAttr = proto.setAttribute;

        proto.setAttribute = function(name, value) {
          if (String(name).toLowerCase() === 'src' && typeof value === 'string') {
            var valStr = value.trim();
            if (valStr.indexOf('http://') === 0 || valStr.indexOf('https://') === 0) {
              var videoTarget = isSourceElement
                ? ((this.closest && this.closest('video')) || this.parentElement || this)
                : this;
              origRemoveAttr.call(this, 'src');
              forwardVideoUrlToNative(videoTarget, valStr);
              return;
            }
          }
          return origSetAttr.apply(this, arguments);
        };

        if (srcDesc && srcDesc.set) {
          Object.defineProperty(proto, 'src', {
            configurable: true,
            get: srcDesc.get,
            set: function(value) {
              if (typeof value === 'string') {
                var valStr = value.trim();
                if (valStr.indexOf('http://') === 0 || valStr.indexOf('https://') === 0) {
                  var videoTarget = isSourceElement
                    ? ((this.closest && this.closest('video')) || this.parentElement || this)
                    : this;
                  origRemoveAttr.call(this, 'src');
                  forwardVideoUrlToNative(videoTarget, valStr);
                  return;
                }
              }
              srcDesc.set.call(this, value);
            }
          });
        }
      }

      if (window.HTMLVideoElement) hookMediaProto(HTMLVideoElement.prototype, false);
      if (window.HTMLSourceElement) hookMediaProto(HTMLSourceElement.prototype, true);
    } catch (e) {}
  })();

  function inspectVideosInTree(root) {
    try {
      if (!root) return;
      if (root.tagName === 'VIDEO' || root.tagName === 'SOURCE') {
        routeVideoToNative(root);
        return;
      }
      if (typeof root.querySelectorAll === 'function') {
        var videos = root.querySelectorAll('video, source');
        for (var i = 0; i < videos.length; i++) {
          routeVideoToNative(videos[i]);
        }
      }
    } catch (e) {}
  }

  applyAsyncDecoding(document);
  inspectVideosInTree(document);

  document.addEventListener('play', function(event) {
    if (event && event.target && event.target.tagName === 'VIDEO') {
      routeVideoToNative(event.target);
    }
  }, true);

  // --- 3. Media List Capture & WebView Background HEIC Prefetch ---
  var trackedMediaItems = [];
  var lastAuthHeader = '';
  var lastApiOrigin = 'https://api.cloudguard.site';

  function recordApiOriginFromUrl(rawUrl) {
    try {
      if (!rawUrl || String(rawUrl).indexOf('/api/') === -1) return;
      var parsed = new URL(String(rawUrl), window.location.href);
      if (parsed.origin && parsed.origin.indexOf('http') === 0) {
        lastApiOrigin = parsed.origin;
      }
    } catch (e) {}
  }

  function getActiveAuthHeader() {
    if (lastAuthHeader) return lastAuthHeader;
    try {
      var t = window.localStorage.getItem('token');
      if (t && t !== 'null' && t !== 'undefined' && t !== 'cookie-session') {
        return 'Bearer ' + t;
      }
    } catch (e) {}
    return '';
  }

  function isHeicAssetInfo(fileName, mimeType, rawUrl) {
    var mime = String(mimeType || '').toLowerCase();
    if (mime === 'image/heic' || mime === 'image/heif' || mime === 'image/heic-sequence' || mime === 'image/heif-sequence') {
      return true;
    }
    var cleanName = String(fileName || '').toLowerCase().trim();
    if (/\.(heic|heif)(\?|#|$)/i.test(cleanName)) {
      return true;
    }
    if (rawUrl) {
      try {
        var parsedUrl = new URL(String(rawUrl), window.location.href);
        if (/\.(heic|heif)$/i.test(parsedUrl.pathname.toLowerCase())) {
          return true;
        }
        var disp = parsedUrl.searchParams.get('response-content-disposition') || '';
        if (/\.(heic|heif)(["';\s]|$)/i.test(disp)) {
          return true;
        }
      } catch (e) {}
    }
    return false;
  }

  function captureMediaListFromResponse(url, rawText) {
    try {
      if (!url || !rawText) return;
      var u = String(url);
      if (u.indexOf('/api/photos') === -1 &&
          (u.indexOf('/api/files') === -1 || u.indexOf('/access') !== -1 || u.indexOf('/download') !== -1)) {
        return;
      }
      var parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
      var arr = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.photos) ? parsed.photos : (parsed && Array.isArray(parsed.files) ? parsed.files : null));
      if (!arr || arr.length === 0) return;

      var normalized = [];
      for (var i = 0; i < arr.length; i++) {
        var item = arr[i];
        if (!item || typeof item !== 'object') continue;
        var id = item._id || item.id;
        if (!id) continue;
        normalized.push({
          id: String(id),
          name: String(item.originalName || item.name || ''),
          mimeType: String(item.mimeType || item.mimetype || '')
        });
      }
      if (normalized.length > 0) {
        trackedMediaItems = normalized;
      }
    } catch (e) {}
  }

  function parseAccessPayloadInfo(url, rawText) {
    try {
      if (!url || !rawText) return null;
      var u = String(url);
      var match = u.match(/\/api\/files\/([^/?]+)\/access/i);
      if (!match || u.indexOf('download=true') !== -1) {
        return null;
      }
      var fileId = match[1];
      var parsed = typeof rawText === 'string' ? JSON.parse(rawText) : null;
      if (!parsed || typeof parsed !== 'object') return null;

      var fileObj = parsed.file && typeof parsed.file === 'object' ? parsed.file : null;
      var fileName =
        (fileObj && (fileObj.originalName || fileObj.name)) ||
        parsed.originalName ||
        parsed.name ||
        '';
      var mimeType =
        (fileObj && (fileObj.mimeType || fileObj.mimetype)) ||
        parsed.mimeType ||
        parsed.mimetype ||
        '';

      if (!fileName || !mimeType) {
        for (var i = 0; i < trackedMediaItems.length; i++) {
          if (trackedMediaItems[i].id === String(fileId)) {
            if (!fileName) fileName = trackedMediaItems[i].name;
            if (!mimeType) mimeType = trackedMediaItems[i].mimeType;
            break;
          }
        }
      }

      var candidateUrl = parsed.accessUrl || parsed.url || (fileObj && fileObj.url) || '';
      var isHeic = isHeicAssetInfo(fileName, mimeType, candidateUrl);

      return {
        fileId: String(fileId),
        parsed: parsed,
        fileObj: fileObj,
        fileName: fileName,
        mimeType: mimeType,
        candidateUrl: candidateUrl,
        isHeic: isHeic
      };
    } catch (e) {
      return null;
    }
  }

  function triggerAdjacentHeicPrefetch(fileId, accessReqUrl) {
    try {
      recordApiOriginFromUrl(accessReqUrl);
      if (!fileId || !trackedMediaItems.length || !window.CloudGuardHeic || typeof window.fetch !== 'function') {
        return;
      }
      var idx = -1;
      for (var i = 0; i < trackedMediaItems.length; i++) {
        if (trackedMediaItems[i].id === String(fileId)) {
          idx = i;
          break;
        }
      }
      if (idx === -1) return;

      var adjIndices = [];
      if (idx + 1 < trackedMediaItems.length) adjIndices.push(idx + 1);
      if (idx - 1 >= 0) adjIndices.push(idx - 1);

      var authHeader = getActiveAuthHeader();
      adjIndices.forEach(function(adjIdx) {
        var adjItem = trackedMediaItems[adjIdx];
        if (!adjItem || !adjItem.id) return;
        if (!isHeicAssetInfo(adjItem.name, adjItem.mimeType, '')) return;
        if (prefetchedHeicIds.has(adjItem.id)) return;
        prefetchedHeicIds.add(adjItem.id);

        var fetchOpts = { credentials: 'include' };
        if (authHeader) {
          fetchOpts.headers = { Authorization: authHeader };
        }
        var accessEndpoint = lastApiOrigin + '/api/files/' + encodeURIComponent(adjItem.id) + '/access';
        window.fetch(accessEndpoint, fetchOpts).then(function(resp) {
          if (!resp || !resp.ok) return null;
          return resp.json();
        }).then(function(payload) {
          if (!payload || typeof payload !== 'object') return null;
          var signedUrl = payload.accessUrl || payload.url || (payload.file && payload.file.url);
          if (!signedUrl) return null;
          return window.fetch(signedUrl);
        }).then(function(mediaResp) {
          if (!mediaResp || !mediaResp.ok) return null;
          return mediaResp.arrayBuffer();
        }).then(function(buf) {
          if (!buf || buf.byteLength < 4) return;
          return decodeHeicBufferWithNative(buf);
        }).catch(function() {});
      });
    } catch (e) {}
  }

  function handleAccessPayloadObserved(url, rawText) {
    var info = parseAccessPayloadInfo(url, rawText);
    if (info && info.fileId) {
      triggerAdjacentHeicPrefetch(info.fileId, url);
    }
  }

  // --- 4. Native Upload Thumbnail Cache & Finalize-Upload Injector ---
  var thumbCache = new Map();
  var fileIdToName = new Map();
  var s3KeyToName = new Map();
  var lastSelectedFileName = null;

  window.__cgReceiveNativeThumb = function(fileName, dataUrl) {
    try {
      if (typeof fileName === 'string' && fileName && typeof dataUrl === 'string' && dataUrl) {
        thumbCache.set(fileName, dataUrl);
      }
    } catch (e) {}
  };

  document.addEventListener('change', function(event) {
    try {
      var target = event && event.target;
      if (!target || target.tagName !== 'INPUT' || target.type !== 'file' || !target.files) {
        return;
      }
      for (var i = 0; i < target.files.length; i++) {
        var f = target.files[i];
        if (!f || !f.name) continue;
        lastSelectedFileName = f.name;
        if (!thumbCache.has(f.name) && window.CloudGuardThumb) {
          window.CloudGuardThumb.postMessage(JSON.stringify({
            fileName: f.name,
            mimeType: f.type || ''
          }));
        }
      }
    } catch (e) {}
  }, true);

  function recordUploadTicket(url, reqBodyRaw, resText) {
    try {
      if (!url || !resText) return;
      var u = String(url);
      if (u.indexOf('/api/files/presigned-url') === -1 && u.indexOf('/api/files/multipart/init') === -1) {
        return;
      }
      var reqObj = typeof reqBodyRaw === 'string' ? JSON.parse(reqBodyRaw) : null;
      var resObj = typeof resText === 'string' ? JSON.parse(resText) : null;
      var fName = reqObj && (reqObj.fileName || reqObj.name || reqObj.filename || reqObj.originalName);
      if (fName && resObj) {
        if (resObj.fileId) fileIdToName.set(String(resObj.fileId), fName);
        if (resObj.s3Key) s3KeyToName.set(String(resObj.s3Key), fName);
      }
    } catch (e) {}
  }

  function injectThumbnailIfMissing(url, rawBody) {
    try {
      if (!url || String(url).indexOf('/api/files/finalize-upload') === -1) {
        return rawBody;
      }
      if (typeof rawBody !== 'string' || !rawBody.trim().startsWith('{')) {
        return rawBody;
      }
      var parsed = JSON.parse(rawBody);
      if (!parsed || parsed.thumbnail) {
        return rawBody;
      }
      var targetName =
        (parsed.fileId && fileIdToName.get(String(parsed.fileId))) ||
        (parsed.s3Key && s3KeyToName.get(String(parsed.s3Key))) ||
        lastSelectedFileName;

      if (targetName && thumbCache.has(targetName)) {
        parsed.thumbnail = thumbCache.get(targetName);
        return JSON.stringify(parsed);
      }
    } catch (e) {}
    return rawBody;
  }

  if (window.XMLHttpRequest && XMLHttpRequest.prototype) {
    var origXhrOpen = XMLHttpRequest.prototype.open;
    var origXhrSend = XMLHttpRequest.prototype.send;
    var origSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    var origXhrAddEventListener = XMLHttpRequest.prototype.addEventListener;

    XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
      try {
        if (String(name).toLowerCase() === 'authorization' && typeof value === 'string' && value.indexOf('Bearer ') === 0) {
          lastAuthHeader = value;
        }
      } catch (e) {}
      return origSetRequestHeader.apply(this, arguments);
    };

    XMLHttpRequest.prototype.open = function(method, url) {
      this.__cgMethod = String(method || 'GET').toUpperCase();
      this.__cgUrl = url;
      recordApiOriginFromUrl(url);
      return origXhrOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function(body) {
      var xhr = this;
      var targetUrl = String(xhr.__cgUrl || '');
      var updatedBody = injectThumbnailIfMissing(targetUrl, body);
      var trackedReqBody = typeof body === 'string' ? body : null;

      if (targetUrl.indexOf('/api/files/presigned-url') !== -1 ||
          targetUrl.indexOf('/api/files/multipart/init') !== -1) {
        origXhrAddEventListener.call(xhr, 'load', function() {
          if (xhr.status >= 200 && xhr.status < 300) {
            recordUploadTicket(targetUrl, trackedReqBody, xhr.responseText);
          }
        });
      }

      if (targetUrl.indexOf('/api/photos') !== -1 ||
          (targetUrl.indexOf('/api/files') !== -1 && targetUrl.indexOf('/access') === -1)) {
        origXhrAddEventListener.call(xhr, 'load', function() {
          if (xhr.status >= 200 && xhr.status < 300) {
            captureMediaListFromResponse(targetUrl, xhr.responseText);
          }
        });
      }

      if (xhr.__cgMethod === 'GET' &&
          /\/api\/files\/[^/?]+\/access/i.test(targetUrl) &&
          targetUrl.indexOf('download=true') === -1) {
        origXhrAddEventListener.call(xhr, 'load', function() {
          if (xhr.status >= 200 && xhr.status < 300) {
            handleAccessPayloadObserved(targetUrl, xhr.responseText);
          }
        });
      }

      if (updatedBody !== body) {
        return origXhrSend.call(xhr, updatedBody);
      }
      return origXhrSend.apply(this, arguments);
    };
  }

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function(input, init) {
      var reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
      var reqMethod = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var nextInit = init;
      var trackedReqBody = init && typeof init.body === 'string' ? init.body : null;
      recordApiOriginFromUrl(reqUrl);

      try {
        if (init && init.headers) {
          var authVal = typeof init.headers.get === 'function'
            ? init.headers.get('Authorization')
            : (init.headers.Authorization || init.headers.authorization);
          if (typeof authVal === 'string' && authVal.indexOf('Bearer ') === 0) {
            lastAuthHeader = authVal;
          }
        }
      } catch (e) {}

      if (init && typeof init.body === 'string') {
        var patchedBody = injectThumbnailIfMissing(reqUrl, init.body);
        if (patchedBody !== init.body) {
          nextInit = Object.assign({}, init, { body: patchedBody });
        }
      }

      return origFetch.call(this, input, nextInit).then(function(response) {
        try {
          if (response && response.ok &&
              (reqUrl.indexOf('/api/files/presigned-url') !== -1 ||
               reqUrl.indexOf('/api/files/multipart/init') !== -1)) {
            response.clone().text().then(function(txt) {
              recordUploadTicket(reqUrl, trackedReqBody, txt);
            }).catch(function() {});
          }

          if (response && response.ok &&
              (reqUrl.indexOf('/api/photos') !== -1 ||
               (reqUrl.indexOf('/api/files') !== -1 && reqUrl.indexOf('/access') === -1))) {
            response.clone().text().then(function(txt) {
              captureMediaListFromResponse(reqUrl, txt);
            }).catch(function() {});
          }

          if (response && response.ok && reqMethod === 'GET' &&
              /\/api\/files\/[^/?]+\/access/i.test(reqUrl) &&
              reqUrl.indexOf('download=true') === -1) {
            response.clone().text().then(function(txt) {
              handleAccessPayloadObserved(reqUrl, txt);
            }).catch(function() {});
          }
        } catch (e) {}
        return response;
      });
    };
  }

  // --- 5. Blob, Attachment Download & Invoice/Target-Blank Bridge ---
  var handledAnchors = new WeakSet();

  if (window.URL && typeof window.URL.createObjectURL === 'function') {
    var origCreateObjectURL = window.URL.createObjectURL.bind(window.URL);
    window.URL.createObjectURL = function(obj) {
      var url = origCreateObjectURL(obj);
      if (obj instanceof Blob) {
        blobStore.set(url, obj);
      }
      return url;
    };
  }

  if (window.URL && typeof window.URL.revokeObjectURL === 'function') {
    var origRevokeObjectURL = window.URL.revokeObjectURL.bind(window.URL);
    window.URL.revokeObjectURL = function(url) {
      setTimeout(function() {
        blobStore.delete(url);
        origRevokeObjectURL(url);
      }, 30000);
    };
  }

  function sanitizeFileName(name) {
    var cleaned = (name || '').trim();
    return cleaned || 'cloudguard_download';
  }

  function extractFileNameFromUrl(rawUrl) {
    try {
      var parsed = new URL(rawUrl, window.location.href);
      if (parsed.pathname.indexOf('/api/payments/invoice/') !== -1) {
        var invSegs = parsed.pathname.split('/').filter(Boolean);
        var orderId = invSegs.length > 0 ? invSegs[invSegs.length - 1] : 'receipt';
        return 'CloudGuard_Invoice_' + orderId + '.pdf';
      }
      var disp = parsed.searchParams.get('response-content-disposition') || '';
      var utfMatch = disp.match(/filename\*=UTF-8''([^;]+)/i);
      if (utfMatch && utfMatch[1]) {
        return decodeURIComponent(utfMatch[1]);
      }
      var asciiMatch = disp.match(/filename="?([^";]+)"?/i);
      if (asciiMatch && asciiMatch[1]) {
        return asciiMatch[1];
      }
      var pathParts = parsed.pathname.split('/').filter(Boolean);
      if (pathParts.length > 0) {
        return decodeURIComponent(pathParts[pathParts.length - 1]);
      }
    } catch (e) {}
    return 'cloudguard_download';
  }

  function forwardBlob(blobUrl, fileName) {
    var storedBlob = blobStore.get(blobUrl);
    var blobPromise = storedBlob
      ? Promise.resolve(storedBlob)
      : fetch(blobUrl).then(function(res) { return res.blob(); });

    blobPromise.then(function(blob) {
      var reader = new FileReader();
      reader.onloadend = function() {
        var result = typeof reader.result === 'string' ? reader.result : '';
        var commaIdx = result.indexOf(',');
        var base64 = commaIdx !== -1 ? result.slice(commaIdx + 1) : result;
        if (window.CloudGuardDownload && base64) {
          window.CloudGuardDownload.postMessage(JSON.stringify({
            fileName: sanitizeFileName(fileName),
            mimeType: blob.type || '',
            base64: base64
          }));
        }
      };
      reader.readAsDataURL(blob);
    }).catch(function() {});
  }

  function handleAnchorNavigationOrDownload(anchor, event) {
    if (!anchor || anchor.tagName !== 'A') return false;
    var href = anchor.getAttribute('href') || anchor.href || '';
    if (!href) return false;

    var resolvedHref = href;
    try {
      if (href.indexOf('blob:') !== 0 && href.indexOf('data:') !== 0) {
        resolvedHref = new URL(href, window.location.href).toString();
      }
    } catch (e) {}

    var isBlob = resolvedHref.indexOf('blob:') === 0;
    var hasDownloadAttr = anchor.hasAttribute('download');
    var isInvoiceUrl = resolvedHref.indexOf('/api/payments/invoice/') !== -1;
    var isAttachmentUrl =
      resolvedHref.indexOf('response-content-disposition=attachment') !== -1 ||
      resolvedHref.indexOf('dl=1') !== -1;
    var isTargetBlank = (anchor.getAttribute('target') || '').toLowerCase() === '_blank';

    if (!isBlob && !hasDownloadAttr && !isAttachmentUrl && !isInvoiceUrl) {
      if (isTargetBlank && (resolvedHref.indexOf('http://') === 0 || resolvedHref.indexOf('https://') === 0)) {
        if (event && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        window.location.href = resolvedHref;
        return true;
      }
      return false;
    }

    if (handledAnchors.has(anchor)) {
      return true;
    }
    handledAnchors.add(anchor);
    setTimeout(function() { handledAnchors.delete(anchor); }, 1000);

    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }

    var fileName = anchor.getAttribute('download') || extractFileNameFromUrl(resolvedHref);

    if (isBlob) {
      forwardBlob(resolvedHref, fileName);
      return true;
    }

    if (window.CloudGuardDownload) {
      window.CloudGuardDownload.postMessage(JSON.stringify({
        fileName: sanitizeFileName(fileName),
        url: resolvedHref,
        authHeader: getActiveAuthHeader(),
        mimeType: isInvoiceUrl ? 'application/pdf' : ''
      }));
    }
    return true;
  }

  if (window.HTMLAnchorElement && HTMLAnchorElement.prototype) {
    var origAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() {
      if (handleAnchorNavigationOrDownload(this, null)) {
        return;
      }
      return origAnchorClick.apply(this, arguments);
    };
  }

  document.addEventListener('click', function(event) {
    var target = event.target;
    var anchor = target && target.closest ? target.closest('a') : null;
    if (anchor) {
      handleAnchorNavigationOrDownload(anchor, event);
    }
  }, true);
})();
''';

  late final WebViewController _controller;
  final Map<String, _PickedFileEntry> _pickedFilesByName =
      <String, _PickedFileEntry>{};
  final Map<String, String> _nativeThumbCache = <String, String>{};
  final Map<String, Future<String?>> _inFlightThumbJobs =
      <String, Future<String?>>{};

  double _progress = 0;
  bool _isLoading = true;
  bool _hasNetworkError = false;
  String? _errorMessage;
  bool _isVideoOverlayOpen = false;

  @override
  void initState() {
    super.initState();
    _enableHighRefreshRate();
    _initWebView();
  }

  Future<void> _enableHighRefreshRate() async {
    if (!Platform.isAndroid) return;
    try {
      await FlutterDisplayMode.setHighRefreshRate();
    } catch (_) {
      // Ignore on unsupported devices or non-Android runtimes.
    }
  }

  String _buildWebBridgeScript() => _webBridgeScriptTemplate;

  Future<void> _heicSerialQueue = Future<void>.value();

  Future<void> _initWebView() async {
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(_bgDark)
      ..setUserAgent(_chromeMobileUserAgent)
      ..addJavaScriptChannel(
        'CloudGuardDownload',
        onMessageReceived: _handleDownloadChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardThumb',
        onMessageReceived: _handleThumbChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardHeic',
        onMessageReceived: _handleHeicChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardVideo',
        onMessageReceived: _handleVideoChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardPrint',
        onMessageReceived: _handlePrintChannelMessage,
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (progress) {
            if (!mounted) return;
            setState(() {
              _progress = (progress / 100).clamp(0.0, 1.0);
              _isLoading = progress < 100;
            });
          },
          onPageStarted: (_) async {
            if (!mounted) return;
            setState(() {
              _isLoading = true;
              _hasNetworkError = false;
              _errorMessage = null;
            });
            try {
              if (Platform.isAndroid) {
                unawaited(_downloadsChannel.invokeMethod<bool>('configureWebView'));
              }
              await _controller.runJavaScript(_buildWebBridgeScript());
            } catch (_) {
              // Ignore transient navigation execution errors.
            }
          },
          onPageFinished: (_) async {
            if (!mounted) return;
            setState(() {
              _isLoading = false;
              _progress = 1;
            });
            try {
              await _controller.runJavaScript(_buildWebBridgeScript());
            } catch (_) {
              // Ignore transient navigation execution errors.
            }
          },
          onNavigationRequest: (request) {
            final url = request.url;
            final isInvoice = url.contains('/api/payments/invoice/');
            final isAttachment =
                url.contains('response-content-disposition=attachment') ||
                url.contains('&dl=1') ||
                url.contains('?dl=1');
            if (isAttachment || isInvoice) {
              unawaited(
                _downloadUrlAndSave(
                  url,
                  _extractFileNameFromUrl(url),
                  mimeType: isInvoice ? 'application/pdf' : null,
                ),
              );
              return NavigationDecision.prevent;
            }
            return NavigationDecision.navigate;
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame == true && mounted) {
              setState(() {
                _isLoading = false;
                _hasNetworkError = true;
                _errorMessage = error.description.isNotEmpty
                    ? error.description
                    : 'Unable to reach CloudGuard. Check your connection.';
              });
            }
          },
        ),
      );

    final platformController = _controller.platform;
    if (platformController is AndroidWebViewController) {
      await platformController.setAllowFileAccess(true);
      await platformController.setAllowContentAccess(true);
      await platformController.setMixedContentMode(MixedContentMode.alwaysAllow);
      await platformController.setMediaPlaybackRequiresUserGesture(false);
      await _downloadsChannel.invokeMethod<bool>('configureWebView');
      await platformController.setOnShowFileSelector(
        (FileSelectorParams params) async {
          try {
            final pickedFiles = params.mode == FileSelectorMode.openMultiple
                ? await FilePicker.pickFiles()
                : <PlatformFile>[?await FilePicker.pickFile()];
            final uris = <String>[];
            for (final picked in pickedFiles) {
              final path = picked.path;
              final uriStr = (path != null && path.isNotEmpty)
                  ? File(path).uri.toString()
                  : picked.uri.toString();
              if (uriStr.isNotEmpty) {
                uris.add(uriStr);
                final pathOrUri =
                    (path != null && path.isNotEmpty) ? path : uriStr;
                _pickedFilesByName[picked.name] = _PickedFileEntry(
                  name: picked.name,
                  pathOrUri: pathOrUri,
                  mimeType: _inferMediaMime(picked.name),
                );
                unawaited(
                  _resolveNativeThumbnail(
                    picked.name,
                    _inferMediaMime(picked.name),
                  ),
                );
              }
            }
            return uris;
          } catch (_) {
            return <String>[];
          }
        },
      );
    }

    await _controller.clearCache();
    await _controller.loadRequest(_initialUri);
  }

  Future<void> _handlePrintChannelMessage(JavaScriptMessage message) async {
    if (!Platform.isAndroid) return;
    try {
      await _downloadsChannel.invokeMethod<bool>(
        'printWebView',
        const <String, dynamic>{'jobName': 'CloudGuard_Invoice'},
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Unable to open print dialog.'),
            backgroundColor: Color(0xFFB91C1C),
          ),
        );
      }
    }
  }

  Future<void> _handleHeicChannelMessage(JavaScriptMessage message) async {
    _heicSerialQueue = _heicSerialQueue.then((_) async {
      await _processHeicChannelMessage(message.message);
    }).catchError((Object _) {});
    await _heicSerialQueue;
  }

  Future<void> _processHeicChannelMessage(String rawMessage) async {
    String? requestId;
    try {
      final decoded = jsonDecode(rawMessage);
      if (decoded is! Map) return;
      final op = decoded['op']?.toString() ?? '';

      if (op == 'appendChunk') {
        final transferId = decoded['transferId']?.toString() ?? '';
        final base64Chunk = decoded['base64Chunk']?.toString() ?? '';
        final reset = decoded['reset'] == true;
        if (transferId.isEmpty || base64Chunk.isEmpty) return;
        await _nativeThumbChannel.invokeMethod<bool>(
          'appendHeicChunk',
          <String, dynamic>{
            'transferId': transferId,
            'base64Chunk': base64Chunk,
            'reset': reset,
          },
        );
        return;
      }

      if (op == 'decode') {
        requestId = decoded['requestId']?.toString();
        final transferId = decoded['transferId']?.toString() ?? '';
        final cacheKey = decoded['cacheKey']?.toString() ?? '';
        if (requestId == null ||
            requestId.isEmpty ||
            transferId.isEmpty ||
            cacheKey.isEmpty) {
          return;
        }

        final result = await _nativeThumbChannel.invokeMapMethod<String, dynamic>(
          'decodeHeicChunksToJpeg',
          <String, dynamic>{
            'transferId': transferId,
            'cacheKey': cacheKey,
          },
        );

        final jpegPath = result?['jpegPath']?.toString() ?? '';
        final byteLength = (result?['byteLength'] as num?)?.toInt() ?? 0;
        if (jpegPath.isEmpty || byteLength <= 0) {
          throw StateError('Empty JPEG decode result');
        }

        const chunkBytes = 307200; // 300 KB raw -> ~400 KB base64
        var offset = 0;
        while (offset < byteLength) {
          final sliceB64 = await _nativeThumbChannel.invokeMethod<String>(
            'readJpegChunk',
            <String, dynamic>{
              'jpegPath': jpegPath,
              'offset': offset,
              'length': chunkBytes,
            },
          );
          if (sliceB64 == null || sliceB64.isEmpty) {
            break;
          }
          if (!mounted) return;
          await _controller.runJavaScript(
            'window.__cgHeicReceiveChunk && '
            'window.__cgHeicReceiveChunk('
            '${jsonEncode(requestId)}, $offset, $byteLength, ${jsonEncode(sliceB64)});',
          );
          offset += chunkBytes;
        }

        if (!mounted) return;
        await _controller.runJavaScript(
          'window.__cgHeicFinish && '
          'window.__cgHeicFinish(${jsonEncode(requestId)}, true, null);',
        );
      }
    } catch (e) {
      debugPrint('[CloudGuardHeic] chunked decode failed: $e');
      if (mounted && requestId != null && requestId.isNotEmpty) {
        try {
          await _controller.runJavaScript(
            'window.__cgHeicFinish && '
            'window.__cgHeicFinish(${jsonEncode(requestId)}, false, ${jsonEncode(e.toString())});',
          );
        } catch (_) {}
      }
    }
  }

  Future<void> _handleVideoChannelMessage(JavaScriptMessage message) async {
    if (_isVideoOverlayOpen || !mounted) return;
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final url = decoded['url']?.toString().trim() ?? '';
      final title = decoded['title']?.toString().trim() ?? 'CloudGuard Video';
      if (url.isEmpty) return;

      final headers = await _buildCloudGuardHeaders(url);
      if (!mounted || _isVideoOverlayOpen) return;

      _isVideoOverlayOpen = true;
      await Navigator.of(context).push<void>(
        PageRouteBuilder<void>(
          opaque: true,
          transitionDuration: const Duration(milliseconds: 160),
          reverseTransitionDuration: const Duration(milliseconds: 140),
          pageBuilder: (routeContext, _, _) => NativeVideoOverlay(
            videoUrl: url,
            title: title.isNotEmpty ? title : 'CloudGuard Video',
            httpHeaders: headers,
            onClose: () => Navigator.of(routeContext).pop(),
          ),
          transitionsBuilder: (_, animation, _, child) => FadeTransition(
            opacity: animation,
            child: child,
          ),
        ),
      );

      await _closeWebLightbox();
    } catch (_) {
      // Ignore malformed video payload.
    } finally {
      _isVideoOverlayOpen = false;
    }
  }

  Future<void> _closeWebLightbox() async {
    try {
      await _controller.runJavaScript('''
(function() {
  var btn = document.querySelector('button[aria-label="Close preview"], button[aria-label="Close"]');
  if (btn) {
    btn.click();
    return;
  }
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
})();
''');
    } catch (_) {
      // Ignore if WebView is navigating or unmounted.
    }
  }

  Future<Map<String, String>> _buildCloudGuardHeaders(
    String targetUrl, {
    String? authHeader,
  }) async {
    final headers = <String, String>{};
    if (authHeader != null && authHeader.isNotEmpty) {
      headers['Authorization'] = authHeader;
    }
    try {
      final uri = Uri.parse(targetUrl);
      if (!uri.host.toLowerCase().endsWith('cloudguard.site')) {
        return headers;
      }
      headers['Referer'] = 'https://cloudguard.site/';
      final cookies = await WebViewCookieManager().getCookies(domain: uri);
      if (cookies.isNotEmpty) {
        headers['Cookie'] =
            cookies.map((c) => '${c.name}=${c.value}').join('; ');
      }
    } catch (_) {}
    return headers;
  }

  Future<void> _handleThumbChannelMessage(JavaScriptMessage message) async {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final fileName = decoded['fileName']?.toString();
      final mimeType = decoded['mimeType']?.toString();
      if (fileName == null || fileName.isEmpty) return;

      final dataUrl = await _resolveNativeThumbnail(fileName, mimeType);
      if (dataUrl == null || dataUrl.isEmpty || !mounted) return;

      await _controller.runJavaScript(
        'window.__cgReceiveNativeThumb && '
        'window.__cgReceiveNativeThumb(${jsonEncode(fileName)}, ${jsonEncode(dataUrl)});',
      );
    } catch (_) {
      // Ignore transient WebView JS evaluation failures.
    }
  }

  Future<String?> _resolveNativeThumbnail(
    String fileName,
    String? mimeType,
  ) async {
    if (!Platform.isAndroid) return null;

    final cached = _nativeThumbCache[fileName];
    if (cached != null) return cached;

    final existingJob = _inFlightThumbJobs[fileName];
    if (existingJob != null) return existingJob;

    final entry = _pickedFilesByName[fileName];
    if (entry == null) return null;

    final effectiveMime =
        (mimeType != null && mimeType.isNotEmpty) ? mimeType : entry.mimeType;

    final job = () async {
      try {
        final result = await _nativeThumbChannel.invokeMethod<String>(
          'generateThumbnail',
          <String, dynamic>{
            'filePath': entry.pathOrUri,
            'mimeType': effectiveMime,
          },
        );
        if (result != null && result.isNotEmpty) {
          _nativeThumbCache[fileName] = result;
          if (_nativeThumbCache.length > 60) {
            _nativeThumbCache.remove(_nativeThumbCache.keys.first);
          }
          if (mounted) {
            try {
              await _controller.runJavaScript(
                'window.__cgReceiveNativeThumb && '
                'window.__cgReceiveNativeThumb(${jsonEncode(fileName)}, ${jsonEncode(result)});',
              );
            } catch (_) {}
          }
        }
        return result;
      } catch (_) {
        return null;
      } finally {
        _inFlightThumbJobs.remove(fileName);
      }
    }();

    _inFlightThumbJobs[fileName] = job;
    return job;
  }

  String? _inferMediaMime(String fileName) {
    final dotIdx = fileName.lastIndexOf('.');
    if (dotIdx == -1 || dotIdx == fileName.length - 1) return null;
    final ext = fileName.substring(dotIdx + 1).toLowerCase();
    const map = <String, String>{
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'webp': 'image/webp',
      'gif': 'image/gif',
      'bmp': 'image/bmp',
      'heic': 'image/heic',
      'heif': 'image/heif',
      'avif': 'image/avif',
      'pdf': 'application/pdf',
      'zip': 'application/zip',
      'mp4': 'video/mp4',
      'mov': 'video/quicktime',
      'webm': 'video/webm',
      'mkv': 'video/x-matroska',
      'avi': 'video/x-msvideo',
      'm4v': 'video/x-m4v',
      '3gp': 'video/3gpp',
    };
    return map[ext];
  }

  Future<void> _handleDownloadChannelMessage(JavaScriptMessage message) async {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;

      final rawFileName = decoded['fileName']?.toString() ?? 'cloudguard_file';
      final base64Payload = decoded['base64']?.toString();
      final downloadUrl = decoded['url']?.toString();
      final authHeader = decoded['authHeader']?.toString();
      final mimeType = decoded['mimeType']?.toString();

      if (base64Payload != null && base64Payload.isNotEmpty) {
        final commaIdx = base64Payload.indexOf(',');
        final cleanBase64 = commaIdx != -1
            ? base64Payload.substring(commaIdx + 1)
            : base64Payload;
        final bytes = base64Decode(cleanBase64);
        final tempPath = await _buildTempFilePath(rawFileName);
        final tempFile = File(tempPath);
        await tempFile.writeAsBytes(bytes, flush: true);

        await _persistTempFileToCloudGuard(
          tempFilePath: tempFile.path,
          rawFileName: rawFileName,
          mimeType: mimeType,
        );
        return;
      }

      if (downloadUrl != null && downloadUrl.isNotEmpty) {
        await _downloadUrlAndSave(
          downloadUrl,
          rawFileName,
          authHeader: authHeader,
          mimeType: mimeType,
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Failed to save downloaded file.'),
            backgroundColor: Color(0xFFB91C1C),
          ),
        );
      }
    }
  }

  Future<void> _downloadUrlAndSave(
    String url,
    String rawFileName, {
    String? authHeader,
    String? mimeType,
  }) async {
    final httpClient = HttpClient();
    try {
      final uri = Uri.parse(url);
      final request = await httpClient.getUrl(uri);
      final headers = await _buildCloudGuardHeaders(url, authHeader: authHeader);
      headers.forEach((k, v) => request.headers.set(k, v));

      final response = await request.close();
      if (response.statusCode < 200 || response.statusCode >= 300) {
        await response.drain<void>();
        throw HttpException('Download failed with HTTP ${response.statusCode}');
      }

      final respContentType =
          response.headers.contentType?.mimeType ?? mimeType;
      final headerName = _extractFileNameFromDisposition(
        response.headers.value('content-disposition'),
      );
      var effectiveName = headerName ?? rawFileName;
      if (respContentType == 'application/pdf' &&
          !effectiveName.toLowerCase().endsWith('.pdf')) {
        effectiveName = '$effectiveName.pdf';
      }

      final tempPath = await _buildTempFilePath(effectiveName);
      final tempFile = File(tempPath);
      final sink = tempFile.openWrite();
      await response.pipe(sink);
      await sink.close();

      await _persistTempFileToCloudGuard(
        tempFilePath: tempFile.path,
        rawFileName: effectiveName,
        mimeType: respContentType,
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Unable to download file.'),
            backgroundColor: Color(0xFFB91C1C),
          ),
        );
      }
    } finally {
      httpClient.close(force: true);
    }
  }

  Future<void> _persistTempFileToCloudGuard({
    required String tempFilePath,
    required String rawFileName,
    String? mimeType,
  }) async {
    final safeName = _sanitizeFileName(rawFileName);
    final resolvedMime =
        (mimeType != null && mimeType.isNotEmpty)
            ? mimeType
            : (_inferMediaMime(safeName) ?? 'application/octet-stream');

    if (Platform.isAndroid) {
      final result = await _downloadsChannel.invokeMapMethod<String, dynamic>(
        'saveToCloudGuardFolder',
        <String, dynamic>{
          'fileName': safeName,
          'mimeType': resolvedMime,
          'tempFilePath': tempFilePath,
        },
      );
      unawaited(File(tempFilePath).delete().catchError((_) => File(tempFilePath)));

      final savedUri = result?['uri']?.toString();
      final savedMime = result?['mimeType']?.toString() ?? resolvedMime;
      if (!mounted) return;

      _showSavedSnackBar(
        label: 'Saved to Downloads/CloudGuard/$safeName',
        onOpen: savedUri == null
            ? null
            : () async {
                final opened = await _downloadsChannel.invokeMethod<bool>(
                  'openSavedFile',
                  <String, dynamic>{
                    'uri': savedUri,
                    'mimeType': savedMime,
                  },
                );
                if (opened != true) {
                  await SharePlus.instance.share(
                    ShareParams(text: 'Downloads/CloudGuard/$safeName'),
                  );
                }
              },
      );
      return;
    }

    // iOS & Desktop fallback: ApplicationDocumentsDirectory/CloudGuard
    final docsDir = await getApplicationDocumentsDirectory();
    final cloudGuardDir =
        Directory('${docsDir.path}${Platform.pathSeparator}CloudGuard');
    if (!await cloudGuardDir.exists()) {
      await cloudGuardDir.create(recursive: true);
    }
    final destFile = _resolveUniqueLocalFile(cloudGuardDir, safeName);
    await File(tempFilePath).copy(destFile.path);
    unawaited(File(tempFilePath).delete().catchError((_) => File(tempFilePath)));

    if (!mounted) return;
    _showSavedSnackBar(
      label: 'Saved to CloudGuard/${destFile.uri.pathSegments.last}',
      onOpen: () async {
        await SharePlus.instance.share(
          ShareParams(files: <XFile>[XFile(destFile.path)]),
        );
      },
    );
  }

  File _resolveUniqueLocalFile(Directory dir, String fileName) {
    var candidate = File('${dir.path}${Platform.pathSeparator}$fileName');
    if (!candidate.existsSync()) return candidate;
    final dot = fileName.lastIndexOf('.');
    final base = dot > 0 ? fileName.substring(0, dot) : fileName;
    final ext = dot > 0 ? fileName.substring(dot) : '';
    var i = 1;
    while (candidate.existsSync() && i < 1000) {
      candidate = File('${dir.path}${Platform.pathSeparator}$base ($i)$ext');
      i++;
    }
    return candidate;
  }

  void _showSavedSnackBar({
    required String label,
    VoidCallback? onOpen,
  }) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          label,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: Colors.white, fontSize: 13),
        ),
        backgroundColor: const Color(0xFF18181B),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: const BorderSide(color: Color(0xFF27272A)),
        ),
        duration: const Duration(seconds: 5),
        action: onOpen == null
            ? null
            : SnackBarAction(
                label: 'Open',
                textColor: _emerald,
                onPressed: onOpen,
              ),
      ),
    );
  }

  String _sanitizeFileName(String rawFileName) {
    final sanitized =
        rawFileName.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_').trim();
    return sanitized.isEmpty ? 'cloudguard_download' : sanitized;
  }

  Future<String> _buildTempFilePath(String rawFileName) async {
    final tempDir = await getTemporaryDirectory();
    final safeName = _sanitizeFileName(rawFileName);
    return '${tempDir.path}${Platform.pathSeparator}${DateTime.now().millisecondsSinceEpoch}_$safeName';
  }

  String? _extractFileNameFromDisposition(String? disp) {
    if (disp == null || disp.isEmpty) return null;
    final utfMatch =
        RegExp(r"filename\*=UTF-8''([^;]+)", caseSensitive: false)
            .firstMatch(disp);
    if (utfMatch != null && utfMatch.group(1) != null) {
      return Uri.decodeComponent(utfMatch.group(1)!);
    }
    final asciiMatch =
        RegExp(r'filename="?([^";]+)"?', caseSensitive: false).firstMatch(disp);
    if (asciiMatch != null && asciiMatch.group(1) != null) {
      return asciiMatch.group(1)!;
    }
    return null;
  }

  String _extractFileNameFromUrl(String rawUrl) {
    try {
      final uri = Uri.parse(rawUrl);
      if (uri.path.contains('/api/payments/invoice/') &&
          uri.pathSegments.isNotEmpty) {
        return 'CloudGuard_Invoice_${uri.pathSegments.last}.pdf';
      }
      final dispName = _extractFileNameFromDisposition(
        uri.queryParameters['response-content-disposition'],
      );
      if (dispName != null && dispName.isNotEmpty) {
        return dispName;
      }
      if (uri.pathSegments.isNotEmpty) {
        return Uri.decodeComponent(uri.pathSegments.last);
      }
    } catch (_) {}
    return 'cloudguard_download';
  }

  Future<void> _retryLoad() async {
    setState(() {
      _hasNetworkError = false;
      _errorMessage = null;
      _isLoading = true;
    });
    await _controller.reload();
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (await _controller.canGoBack()) {
          await _controller.goBack();
        } else {
          await SystemNavigator.pop();
        }
      },
      child: Scaffold(
        backgroundColor: _bgDark,
        body: SafeArea(
          child: Stack(
            children: [
              if (_hasNetworkError)
                _buildOfflineView()
              else
                _buildWebView(),
              if (_isLoading && !_hasNetworkError)
                Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  child: LinearProgressIndicator(
                    value: _progress > 0 && _progress < 1 ? _progress : null,
                    minHeight: 2,
                    backgroundColor: Colors.transparent,
                    valueColor: const AlwaysStoppedAnimation<Color>(_emerald),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildWebView() {
    if (Platform.isAndroid && _controller.platform is AndroidWebViewController) {
      return WebViewWidget.fromPlatformCreationParams(
        params: AndroidWebViewWidgetCreationParams(
          controller: _controller.platform,
          displayWithHybridComposition: true,
        ),
      );
    }
    return WebViewWidget.fromPlatformCreationParams(
      params: PlatformWebViewWidgetCreationParams(
        controller: _controller.platform,
      ),
    );
  }

  Widget _buildOfflineView() {
    return Container(
      color: _bgDark,
      width: double.infinity,
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Icon(
            Icons.wifi_off_rounded,
            color: Color(0xFFEF4444),
            size: 48,
          ),
          const SizedBox(height: 16),
          const Text(
            'Connection Lost',
            style: TextStyle(
              color: Colors.white,
              fontSize: 18,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            _errorMessage ?? 'Unable to connect to CloudGuard.',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: Colors.grey.shade400,
              fontSize: 13.5,
            ),
          ),
          const SizedBox(height: 20),
          ElevatedButton.icon(
            onPressed: _retryLoad,
            style: ElevatedButton.styleFrom(
              backgroundColor: _emerald,
              foregroundColor: Colors.black,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
              ),
            ),
            icon: const Icon(Icons.refresh_rounded),
            label: const Text(
              'Retry',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
