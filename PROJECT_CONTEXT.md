# CloudGuard Project Context & Onboarding Guide 🛡️

> [!IMPORTANT]
> ### 🚨 MANDATORY AI AGENT & DEVELOPER RULE
> **Any AI model or developer executing a prompt or modifying code in this repository MUST automatically update `PROJECT_CONTEXT.md` and `DESIGN.md` before committing whenever features, architecture, routes, or UI/UX rules change.**  
> **NEVER alter or overwrite the public `README.md` unless explicitly requested by the user.** The public `README.md` is reserved for public GitHub visitors and portfolio presentation.

---

## 📖 Project Overview & Core Philosophy

CloudGuard is an enterprise-grade, privacy-first secure cloud vault and digital asset management platform. It combines static AI malware detection, direct cloud object storage, and high-performance client-side media pipelines to deliver lightning-fast previews with **near-zero EC2 server load**.

### 🔐 Security & Encryption Architecture: Zero-Trust vs. E2EE
CloudGuard intentionally implements **server-side AES-256 encryption at rest** and **TLS 1.3 in transit** combined with **Zero-Trust per-request access control**, rather than blind client-side zero-knowledge end-to-end encryption (E2EE):
1. **Server-Side AES-256 Encryption at Rest:** Backblaze B2 encrypts stored assets at rest with AES-256.
2. **Zero-Trust Ephemeral Access:** Every file download, thumbnail, and stream request requires short-lived, HMAC-SHA256 presigned tokens (`/api/files/:id/access` and `/api/photos`) generated on demand following strict tenant authentication and quota validation.
3. **Intentional Non-Zero-Knowledge Rationale:** Client-side zero-knowledge encryption prevents servers from inspecting file headers, rendering automated malware scanning, static PE heuristic classification, and account password recovery impossible. CloudGuard balances enterprise-grade encryption with automated malware prevention and threat detection.

### 🔑 Two-Factor Authentication (TOTP 2FA) Architecture
CloudGuard implements RFC 6238 Time-Based One-Time Password (TOTP) two-factor authentication with single-use recovery backup codes:
1. **Zero Client Compute Overhead:** 2FA cryptographic secret generation and QR code rasterization execute entirely on the backend (`otplib` and `qrcode`). No heavy crypto packages are shipped in the client bundle.
2. **AES-256-GCM Encrypted Secret Storage:** TOTP secrets are encrypted at rest using AES-256-GCM with a dynamic initialization vector (IV) and authentication tag before saving to MongoDB, preventing database exposure from compromising plaintext secrets. Secrets and backup codes have `select: false` by default in Mongoose.
3. **Single-Use Recovery Codes:** Enabling 2FA generates 8 cryptographically secure 8-character recovery codes (`XXXX-XXXX`) hashed with bcrypt in MongoDB. Using a backup code during a 2FA challenge atomically purges it from the user's array.
4. **Two-Stage Authentication Flow:** When a user with 2FA enabled submits valid credentials via `/api/auth/login` or Google OAuth (`/api/auth/google`), the backend issues an ephemeral 5-minute JWT (`purpose: '2fa_pending'`). The user must verify a 6-digit TOTP code or recovery code via `/api/auth/2fa/verify-login` (protected by `otpLimiter`) to receive a full 7-day session token.

### 🍪 HttpOnly Session Authentication & Origin CSRF Guard
To eliminate XSS-based session hijacking risks:
1. **HttpOnly Cookie Storage (`cg_auth_token`):** Primary API session JWTs are stored in an `HttpOnly; Secure; SameSite=None; Domain=.cloudguard.site` cookie issued with a 7-day lifetime (`SameSite=Lax` in local development). JavaScript cannot access the session JWT.
2. **Origin CSRF Protection:** All state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) that rely on the cookie session without an explicit `Authorization: Bearer` header must pass strict Origin/Referer matching against `ALLOWED_ORIGINS`. Machine-to-machine endpoints (like `/api/payments/webhook`) are exempted.
3. **Dual Authentication & Header Cleansing:** `server/middleware/auth.js` checks `req.cookies?.cg_auth_token` first, falling back to direct raw header cookie parsing (`req.headers.cookie`) and backward-compatible `Authorization: Bearer` headers while filtering invalid literals (`Bearer null`, `Bearer undefined`, `Bearer cookie-session`). Session version comparison is normalized (`Number(decoded.tokenVersion ?? 0) === Number(dbUser.tokenVersion ?? 0)`) across all login/2FA flows. The frontend guarantees `withCredentials = true` on all Axios requests and wraps `window.fetch` to ensure `credentials: 'include'` across all `https://cloudguard.site` -> `https://api.cloudguard.site` calls. Production cookie issuance in `server/utils/edgeAuth.js` reliably sets `domain: '.cloudguard.site'` by evaluating `origin`, `host`, `x-forwarded-host`, `referer`, `CLIENT_URL`, and `API_URL`.
4. **Instant Invalidation & Redirect Loop Safeguards:** Session revocation (logout, password change, account deletion) increments `tokenVersion` in MongoDB and clears both `cg_auth_token` and `cg_vault_session` cookies. On genuine authenticated 401 errors (excluding non-fatal background telemetry like `/storage-stats`) or arrival at `/login?expired=true`, `cg_session_active` and user tokens are cleared from browser storage, preventing infinite `/dashboard` <-> `/login?expired=true` loops while logging structured `[Auth Redirect Trigger]` telemetry. Post-2FA login (`handleVerify2FA`) uses hard navigation (`window.location.href`) to ensure newly attached HttpOnly session cookies settle before mounting dashboard data queries against modular cookie-aware endpoints (`/api/files/storage-stats`, `/api/auth/storage-stats`).

### 🛡️ DPDP-Compliant Deletion Audit & Abuse Prevention
To prevent repeat free-trial farming and refund cycling after account deletion without retaining plaintext PII:
1. **One-Way Salted HMAC-SHA256 Email Logging (`DeletedAccountLog`):** When a user triggers account erasure (`DELETE /api/auth/account`), their personal details, files, and database records are permanently erased. Simultaneously, a salted HMAC-SHA256 digest (`hashDeletedEmail(email)`) is upserted into `DeletedAccountLog` with `hadTrial: true`, `claimedRefund: boolean`, and `deletedAt: Date`.
2. **Free-Trial Consumption on Re-Signup:** If a previously deleted email re-registers via local registration or Google OAuth, the system permits account creation but immediately marks the trial as consumed (`trialAlreadyUsed: true`, `plan: 'free'`, `trialExpiresAt = new Date()`, `storageLimit = 0`, `subscription.status = 'expired'`). The user cannot upload assets until subscribing to a paid plan.
3. **Persistent Refund Abuse Mitigation:** Prior refund history (`claimedRefund: true`) persists across account cycles, permanently preventing repeat 7-day annual refunds (`server/routes/payments.js`).

### 🤖 Env-Gated Cloudflare Turnstile Bot Protection
To eliminate automated credential stuffing, bot-driven trial farming, and OTP flooding:
1. **Protected Endpoints:** Email/password registration (`/api/auth/register`), login (`/api/auth/login`), and password-reset OTP dispatch (`/api/auth/forgot-password`) enforce single-use Turnstile token validation.
2. **Safe Rollout Guard:** Verification is strictly env-gated (`TURNSTILE_SECRET_KEY`). If unconfigured, the verification helper safely skips validation (`{ success: true, skipped: true }`), ensuring local development and staging environments function seamlessly.
3. **Bounded Verification Latency:** Backend verification to Cloudflare's `siteverify` API is bound to a 4000ms timeout (`AbortSignal.timeout(4000)`).
4. **OAuth, Secondary Auth & Native APK Exemption:** Google OAuth (`/api/auth/google`), 2FA challenges (`/api/auth/2fa/verify-login`), logout (`/api/auth/logout`), and OTP resend requests (`/api/auth/resend-otp`) remain completely unencumbered by Turnstile. Verified CloudGuard Android APK requests carrying both `User-Agent` matching `CloudGuardApp/` and `X-CloudGuard-Platform` containing `'android'` (normalized across comma-joined/array headers) are also exempted from Turnstile on `/register`, `/login`, and `/forgot-password` (logging `[Turnstile Reject]` with `path`, `ua`, `platform`, and `origin` on any Turnstile 400 failure), while strictly enforcing `authLimiter`/`otpLimiter` and an in-memory per-email OTP/reset cooldown (`60s` minimum interval, max `3/hour`, returning HTTP `429`). Standard browser requests continue enforcing Turnstile strictly.
5. **Adaptive Client Widget & Resend Routing:** The client active auth view (`AuthPage.jsx` mounted at `/login` in `App.jsx`; legacy `Auth.jsx` purged) detects native APK mode dynamically via `checkIsNativeApp()` (`window.__CG_NATIVE_APP__ === true || /CloudGuardApp/i.test(navigator.userAgent)`): in standard browsers it renders a dark-theme Turnstile challenge (`theme: 'dark'`) when `VITE_TURNSTILE_SITE_KEY` is present with automatic token refresh on errors and mode switches; in native APK sessions it omits Turnstile mounting/submission checks and attaches `X-CloudGuard-Platform: android`. `handleResendOtp` calls `POST /api/auth/resend-otp` with `{ withCredentials: true }`, ensuring resend requests succeed without requiring Turnstile tokens while on the OTP view (where the widget is unmounted). Upon activation, `handleVerifyActivationOtp` executes hard navigation (`window.location.href = dest`) to cleanly initialize session cookies.

### 🕵️ Founder Monitor & Cloaked Admin Architecture
For platform operations, financial tracking, storage monitoring, and manual Cashfree refund vault resets:
1. **Dynamic Backend Route Targeting:** The Founder Monitor UI (`client/src/pages/AdminMonitor.jsx` accessed at `/monitor`) resolves `API_BASE_URL` dynamically (`(import.meta.env.VITE_API_URL || (window.location.hostname.endsWith('cloudguard.site') ? 'https://api.cloudguard.site' : 'http://localhost:5000')).replace(/\/$/, '')`). This ensures all API queries (`GET /api/admin/overview`, `POST /api/admin/users/:userId/reset-refund`) route directly to the backend API origin instead of hitting Cloudflare Pages frontend routes (preventing `404 Not Found`).
2. **Credentialed Requests & Header Hygiene:** Axios calls enforce `{ withCredentials: true }` and systematically strip invalid token placeholders (`Bearer null`, `Bearer cookie-session`), allowing requests to authenticate seamlessly via the primary `HttpOnly` session cookie (`cg_auth_token`).
3. **Multi-Identifier Normalization & Cookie Fallback:** Admin authorization middleware (`server/middleware/requireAdmin.js`) resolves user IDs across `req.user?.id || req.user?._id || req.user?.userId`. If `req.user` is absent, it parses `cg_auth_token` from cookies or raw headers, Bearer tokens, or query parameters. If `req.user?.email` matches `ADMIN_EMAILS`, requests are allowed immediately; otherwise, MongoDB is queried for the user's email.
4. **Cloaked 404 Security:** Any unauthenticated, expired, invalid, or non-admin request receives a `404 Not Found` response rather than `401 Unauthorized` or `403 Forbidden`, keeping the existence of the administrative monitor endpoint hidden from unauthorized viewers.

### ⚡ Zero-EC2-Load & Zero-Egress Storage Architecture

Traditional cloud storage platforms process and transcode files on expensive backend application servers, driving up compute bills and introducing severe I/O bottlenecks. CloudGuard operates on a radically different architectural model:

1. **Direct Object Storage Transfer & Zero-Egress CDN:** All bulk file payloads stream directly to private Backblaze B2 (`cloudguard-vault-b2`, `eu-central-003`) via browser-direct presigned `PUT`/multipart uploads. Downstream file downloads, media streaming, and thumbnails are proxied through a specialized Cloudflare Worker (`cloudguard-b2-egress` on `files.cloudguard.site`) enabling $0/GB egress via the Cloudflare Bandwidth Alliance. The Node.js EC2 backend never proxies heavy file streams.
2. **Client-Side Thumbnail Ingestion:** Compact 320px WebP thumbnails (quality 0.78) are extracted in the user's browser during upload (`thumbnailHelper.js`) across all picture formats (JPEG, PNG, WebP, GIF, BMP, SVG, AVIF, HEIC, HEIF, TIFF, ICO), decoding HEIC/HEIF off-thread via WASM (`heicDecoder.js` -> `heicWorker.js` with `heic2any` fallback), trying `createImageBitmap` with `URL.createObjectURL` fallback for SVG/ICO, and storing directly to `thumbnails/{userId}/` in B2 upon upload finalization (`POST /api/files/finalize-upload`).
3. **Off-Thread Browser Previews:** High-resolution HEIC/HEIF decoding runs off the main UI thread via a dedicated Web Worker (`heicWorker.js`) using WebAssembly `libheif-js`.
4. **Zero-Server Card & Inline Text Previews:** Grid card visual previews for PDFs (first-page canvas rendering via `pdfjs-dist`), text/code files (first 2 KB HTTP Range requests), and video frame snapshots execute 100% inside the browser (`cardPreviewGenerator.js`). Inline text/code modal previews (`fetchTextPreviewContent` in `App.jsx` across `txt`, `md`, `json`, `js`, `jsx`, `ts`, `tsx`, `html`, `css`, `py`, `java`, `c`, `cpp`, `log`, `xml`, `yaml`, `yml`, `csv`) plus `window.fetch` / Axios request interceptors (`main.jsx`, `App.jsx`, `api.js`) never attach `Authorization: Bearer ...` headers to external storage hosts (`files.cloudguard.site`, `backblazeb2.com`, `amazonaws.com`) or `X-Amz-Signature` URLs, using `credentials: 'omit'` on external presigned storage URLs (with `cg_vault_session` `credentials: 'include'` and `'omit'` fallback on `files.cloudguard.site`).
5. **Instant Frame-1 Video Streaming & Document Previews:** Videos stream via HTML5 players configured with `preload="metadata"` and programmatic `onLoadedData` playback triggers (avoiding Chromium `autoPlay` buffering stalls) alongside thumbnail posters. Microsoft Word (`.docx`) previews render 100% in-browser via `DocxPreviewModal` using `jszip` with a single outer scrollbar.
6. **CDN Edge Authentication (`cg_vault_session`):** Downstream media access on `files.cloudguard.site` is guarded at the Cloudflare Worker edge by an `HttpOnly; Secure; SameSite=None; Domain=.cloudguard.site` HMAC-SHA256 signed session cookie (`server/utils/edgeAuth.js`). The edge worker enforces tenant path isolation (`/uploads/<userId>/`, `/thumbnails/<userId>/`), Referer validation, and cross-origin authentication (`crossOrigin="use-credentials"` on client `<img>`/`<video>` elements). Presigned GET URLs are short-lived (300s for previews/thumbnails, 60s for downloads).
7. **Mobile Modal Geometry & Header Resilience:** File preview modals (`DocxPreviewModal` and `UnifiedFilePreviewModal` in `App.jsx`, alongside media Lightbox in `PhotosView.jsx`) protect narrow mobile viewports (`360px`–`393px`) by using `fixed inset-0 z-50 w-screen max-w-full overflow-x-hidden` overlay and `w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col` inner containers. Headers enforce `flex items-center justify-between gap-2 sm:gap-3 w-full max-w-full px-3 sm:px-4 py-3 border-b border-white/10 shrink-0`, with left title wrappers styled as `flex items-center gap-2 min-w-0 flex-1 overflow-hidden`, title elements styled as `block min-w-0 flex-1 truncate text-sm sm:text-base font-medium text-white` (`title={originalName || name}`), and right action clusters styled as `<div className="flex items-center gap-2 shrink-0">` containing both Download and Close (`X`) buttons (`shrink-0`).
8. **Signed-URL Prefetch Cache, Video Posters & Single Loader:** In `App.jsx` and `PhotosView.jsx`, `accessUrlCache` maintains a 25-minute TTL cache for presigned media access URLs. Cards, table rows, and action menus trigger non-blocking `onMouseEnter`/`onTouchStart` prefetch (`prefetchFileAccessUrl`) against the lightweight JSON endpoint without downloading media bytes. `GET /api/files` (`router.get('/')`) includes `thumbnailKey` in projections and signs 5-minute WebP thumbnail URLs (rewritten via `process.env.CDN_DOWNLOAD_URL` if configured) attached to all file records and `GET /api/files/:id/access`. Video components display instant blurred thumbnails (`filter blur-sm opacity-60 object-contain`) and `poster={thumbnailUrl}` while streaming URLs resolve or videos buffer, with at most ONE centered loader (`Loader2 animate-spin`) that clears immediately on playback ready (`onLoadedData`, `onCanPlay`, `onPlaying`, `onLoad`), completely eliminating duplicate secondary spinners below the viewport.
9. **Universal Image Thumbnails, HEIC Grid Fallback & B2 Backfill Scripts:** `thumbnailHelper.js` generates 320px WebP thumbnails across all image MIME types (`/^image\//i`) and extensions (`/\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|tiff?|ico)$/i`), routing `.heic`/`.heif` through WASM `heicDecoder.js` (`heic2any` fallback) and standard/vector images through `createImageBitmap` + `URL.createObjectURL` fallback. `PhotosView.jsx` (`PhotosThumbnailTile`) and `FileGridCard.jsx` / `cardPreviewGenerator.js` never feed raw `.heic`/`.heif` URLs into `<img>` and transparently decode missing/errored `.heic`/`.heif` thumbnails via `heicDecoder.js` with in-memory `Map` caching. Existing B2 vault images missing `thumbnailKey` can be backfilled via `server/scripts/backfillImageThumbnails.js` (`sharp` + `heic-convert` fallback) or `ai-service/backfill_heic_thumbnails.py`.
10. **Same-Origin PDF.js Worker & Persistent Thumbnail Cache:** `cardPreviewGenerator.js` bundles `pdf.worker.min.mjs` via Vite's `?url` import, ensuring matching versioning on the same origin without external CDN dependency. Calls to `pdfjsLib.getDocument()` pass `{ url: accessUrl, withCredentials: false }` to prevent S3 CORS rejection on signed URLs. Page 1 is rendered to an off-screen `<canvas>` at scale `~0.6–0.8`, encoded as Base64 WebP (with PNG fallback), and stored in `pdfThumbnailCache` (Map keyed by `file._id`). `FileGridCard.jsx` reads `pdfThumbnailCache` synchronously on mount, eliminating re-fetches and re-renders across folder switches.

---

## 🛠️ Tech Stack & Infrastructure

| Layer | Technologies & Services | Hosting & Deployment |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite 8, Tailwind CSS v4, Lucide Icons, PDF.js (`pdfjs-dist`), `libheif-js` (WASM), JSZip, Framer Motion, Axios | **Cloudflare Pages / Vercel** (Continuous deployment from `main`) |
| **Backend Gateway** | Node.js (>=18), Express 4, Mongoose 8, Multer (memoryStorage), AWS SDK v3 (`@aws-sdk/client-s3`), Helmet, Rate Limiter, Resend API | **AWS EC2** (Ubuntu Linux, Nginx reverse proxy, PM2) |
| **Cloud Storage & CDN** | Private Backblaze B2 (`cloudguard-vault-b2`, `eu-central-003`) & Cloudflare Worker (`cloudguard-b2-egress` on `files.cloudguard.site`) | Direct browser presigned PUT/multipart uploads & $0/GB egress CDN caching |
| **Database** | MongoDB (Atlas / Self-Hosted) | High-speed compound indexes (`userId`, `folderId`, `isTrash`) |
| **Payment Gateway** | Cashfree Payments (REST API & Webhooks) | Essential (50GB), Pro (100GB), Ultra (200GB) subscription tiers |
| **AI Malware Service** | Python 3, FastAPI, Scikit-learn (Random Forest), Pefile, Boto3 | Isolated microservice performing static structural analysis on PEs (≤ 512 MB) |
| **Admin & Telemetry** | Founder Monitor (`AdminMonitor.jsx` & `admin.js`) | Real-time system vitals, telemetry, user quotas, and refund controls |

---

## 📁 Repository Map

```
CloudGuard/
├── client/                               # Frontend Single-Page Application (React 19 + Vite + Tailwind v4)
│   ├── src/
│   │   ├── App.jsx                       # Core dashboard controller, DocxPreviewModal (single scrollbar), folder navigation
│   │   ├── main.jsx                      # React root mount
│   │   ├── index.css                     # Global styles, Tailwind base layer, and page-level scrollbar control
│   │   ├── config.js                     # Dynamic API base URL configuration
│   │   ├── context/
│   │   │   └── NotificationContext.jsx   # Ephemeral unread-only share notifications, desktop Bell tray, and mobile inbox feed
│   │   ├── components/
│   │   │   ├── FileGridCard.jsx          # Unified Google Drive-style file cards with live preview integration
│   │   │   ├── FilePreviewModal.jsx      # Universal media & document lightbox with 25-item LRU cache
│   │   │   ├── BinView.jsx               # Trash management, soft-delete restoration, and permanent purge
│   │   │   ├── Sidebar.jsx               # Navigation drawer, storage quota indicator, and view toggles
│   │   │   ├── MoveModal.jsx             # Recursive folder destination picker
│   │   │   ├── FileDetailsModal.jsx      # File metadata, MIME details, and audit history
│   │   │   ├── FolderDetailsModal.jsx    # Recursive folder statistics and size calculation
│   │   │   ├── ShareModal.jsx            # Owner email sharing, recipient list, and viewer revocation modal
│   │   │   ├── StorageCleanerModal.jsx   # Smart Duplicate & Largest-File Cleaner modal with safe Move to Bin cleanup
│   │   │   ├── StorageQuotaBanner.jsx    # Quota threshold warning banner
│   │   │   ├── SubscriptionAlertBanner.jsx # Billing and expiration alerts
│   │   │   ├── TrialBanner.jsx           # 14-day evaluation countdown banner (hidden when trial used/expired)
│   │   │   ├── ZipArchivePreview.jsx     # Client-side JSZip archive explorer with zip-bomb guards
│   │   │   └── ProfileSettings.jsx       # Profile, password, 2FA management & account controls
│   │   ├── pages/
│   │   │   ├── PhotosView.jsx            # High-performance media gallery & photo lightbox
│   │   │   ├── AdminMonitor.jsx          # Founder telemetry, storage consumption, and account controls
│   │   │   ├── AuthPage.jsx              # Sign-up, Sign-in, 2FA challenge, and OAuth flows
│   │   │   ├── LandingPage.jsx           # Public landing and product showcase
│   │   │   ├── Pricing.jsx               # Cashfree subscription tiers and upgrade flows
│   │   │   └── Settings.jsx              # User preferences, security, and profile settings
│   │   ├── utils/
│   │   │   ├── accessUrlCache.js         # 25-min TTL presigned URL cache with in-flight deduplication
│   │   │   ├── cardPreviewGenerator.js   # Viewport-gated PDF.js, Range-text, and video frame generator
│   │   │   ├── heicDecoder.js            # HEIC decoding manager, priority queue, and watchdog
│   │   │   ├── thumbnailHelper.js        # Upload-time thumbnail extractor (EXIF-aware, 320px WebP, all image formats + WASM HEIC)
│   │   │   ├── folderUpload.js           # Recursive folder tree parsing on drag-and-drop
│   │   │   ├── formatters.js             # Byte size, date, and extension utilities
│   │   │   └── cashfree.js               # Cashfree client checkout integration
│   │   └── workers/
│   │       └── heicWorker.js             # Dedicated Web Worker running libheif-js WASM off the main thread
│   └── package.json
├── server/                               # Backend Gateway (Node.js + Express + MongoDB)
│   ├── server.js                         # Application entry point, global middleware, and route mounting
│   ├── routes/
│   │   ├── files.js                      # Uploads, multipart chunking, presigning, ZIP stream proxy, trash, and permanent purge
│   │   ├── folders.js                    # Hierarchical directory CRUD and single-query BFS subtree lookups
│   │   ├── photos.js                     # Media-specific presigned thumbnail and preview indexing
│   │   ├── shares.js                     # Tenant-isolated read-only file/folder sharing and direct B2 access URLs
│   │   ├── notifications.js              # In-app share notification feed, read/toasted state updates
│   │   ├── auth.js                       # JWT authentication, Argon2/Bcrypt hashing, and OTP verification
│   │   ├── payments.js                   # Cashfree subscriptions, webhooks, and PDF invoice generation
│   │   └── admin.js                      # Founder analytics, user quotas, and storage reconciliation
│   ├── models/
│   │   ├── User.js                       # User schema, storage limits, and subscription state
│   │   ├── File.js                       # File metadata, s3Key, thumbnailKey, and securityStatus
│   │   ├── Folder.js                     # Recursive directory schema with unique sibling constraint
│   │   ├── Share.js                      # Viewer share grants (ownerId, recipientId, itemType, itemId)
│   │   ├── Notification.js               # In-app share notifications with 7-day TTL index
│   │   └── Payment.js                    # Payment transaction and subscription history
│   ├── middleware/
│   │   ├── auth.js                       # Bearer JWT verification
│   │   ├── sanitize.js                   # Defense-in-depth NoSQL, control-byte, and input validators
│   │   ├── requireAdmin.js               # Admin/Founder role verification
│   │   ├── ownership.js                  # Multi-tenant resource ownership validator
│   │   └── rateLimiter.js                # Distributed IP rate limiting
│   ├── utils/
│   │   ├── tenantQuery.js                # Multi-tenant MongoDB query builder
│   │   ├── s3Delete.js                   # Backblaze B2 S3 key and version purging
│   │   ├── emailService.js               # Resend transactional email integration
│   │   └── edgeAuth.js                   # HMAC-SHA256 signing for cg_vault_session edge cookie and CDN download URLs
│   ├── scripts/
│   │   └── backfillImageThumbnails.js    # One-time B2 backfill script (320px WebP via sharp + heic-convert fallback)
│   └── package.json
├── ai-service/                           # Static PE Malware Detection & Media Backfill Microservice
│   ├── main.py                           # FastAPI application and S3 header scanner
│   ├── backfill_heic_thumbnails.py       # One-time CLI engine backfilling 512px WebP thumbnails for legacy HEIC/HEIF files
│   ├── train_model.py                    # Random Forest training script
│   └── rf_model.pkl                      # Serialized Scikit-learn classification model
├── README.md                             # Public GitHub portfolio front page (UNTOUCHED)
├── PROJECT_CONTEXT.md                    # Internal project context & AI onboarding guide (this file)
├── DESIGN.md                             # Living architectural specification & UI/UX design rules
└── AGENTS.md                             # Automated guidelines and guardrails for AI coding assistants
```

---

## 🔒 Strict Engineering Guardrails

1. **Frontend-Only vs. Backend Isolation:** Never modify files in `server/**` during frontend-only tasks. The backend runs on an EC2 instance with strict resource constraints; all media transformations, thumbnail extraction, and previews must remain on the client browser.
2. **Single Global Outer Scrollbar:** Never introduce nested `overflow-y-auto`, `overflow-y-scroll`, or artificial height caps (`max-h-`, `h-[calc(...)]`) on file/folder lists. The document body (`html { overflow-y: auto }`) handles all vertical scrolling. Only modals, slide-out drawers, and table horizontal overflows (`md:overflow-x-auto`) may manage local scrolling. Outer layout wrappers enforce `overflow-x: clip` rather than `overflow-x: hidden` to avoid creating scroll containers that break `position: sticky`.
3. **Consistent Green (`emerald-500`) Selection:** All item selection borders, checkboxes, and highlight tints across **Photos**, **My Files**, **Recents**, and **Bin** must use the unified `emerald-500` color scheme.
4. **Mandatory Build Verification:** Always run `npm --prefix client run build` after editing client files to ensure zero compilation or bundling regressions before committing.
5. **Route-Aware Canonical & Robots SEO Rule:** Public marketing and legal routes (`/`, `/pricing`, `/security`, `/privacy`, `/terms`, `/refund-policy`, `/contact`) dynamically update `<link rel="canonical">` to `https://cloudguard.site{pathname}` and `<meta name="robots">` to `index, follow`. Private, authenticated, and utility routes (`/dashboard`, `/login`, `/monitor`, `/reset-password/*`, etc.) dynamically set `<meta name="robots">` to `noindex, nofollow` and fallback canonical to `https://cloudguard.site/` to prevent private vault views or transient auth screens from leaking into search indexes.
6. **Scrollbar-Free Sticky Legal TOC Navigation:** In legal documentation pages (Privacy Policy, Terms of Service), the "On This Page" TOC sidebar uses `lg:sticky lg:top-20 lg:self-start` with `items-start` on the grid parent, staying pinned through the entire document without any inner scrollbars (`overflow-y-auto` and `max-h-*` strictly prohibited on the sidebar). Compact vertical spacing (`p-4` card padding, `space-y-0.5` on links, `space-y-3` on aside) ensures all section items and navigation action buttons display completely without clipping across standard viewport heights (~600px). Target sections use `scroll-mt-24` for clean offset below the sticky header.
7. **TOTP Two-Factor Authentication (2FA) Security Standards:** All 2FA verification endpoints are rate-limited (`otpLimiter`). TOTP secrets are encrypted with AES-256-GCM at rest and never exposed to the client. Recovery backup codes are hashed using bcrypt and enforced as strictly single-use. The client UI provides both QR scan and manual copy keys during setup, alongside `.txt` download and copy utilities for emergency recovery codes.
8. **Defense-in-Depth Input Sanitization & Character Policy:**
   - **Global NoSQL & Control-Byte Sanitizer:** `globalSanitizeMiddleware` (`server/middleware/sanitize.js`) recursively scans `req.body`, `req.query`, and `req.params`, immediately stripping keys starting with `$` or containing `.` to prevent MongoDB query selector injection.
   - **Control-Character Stripping:** Removes null bytes (`\0`) and non-printable ASCII control bytes (`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]`) from all incoming strings, while strictly exempting sensitive credential keys (`['password', 'currentPassword', 'newPassword', 'credential', 'tempToken', 'token']`) so bcrypt passwords and cryptographic tokens are never altered.
   - **Display Name Policy:** Names are capped at 2..60 characters and must not contain `< > { } [ ] ;` or script tags. Both client Display Name inputs (`ProfileSettings.jsx`, `Auth.jsx`, `AuthPage.jsx`) enforce `maxLength={60}` and reactive character stripping on change.
   - **Vault Item Constraints & Colon Normalization:** Files and folders are validated via `validateVaultItemName` (1..120 chars), forbidding `.` / `..`, control characters, and filesystem-breaking characters `[<>:"/\\|?*]`. For uploaded filenames (e.g. macOS screenshot timestamps), colons (`:`) are automatically normalized to hyphens (`-`) during upload initialization (`/presigned-url` and `/multipart/init`) before vault character validation. In folder uploads (`folderUpload.js`), each directory segment is pre-validated client-side against the 50-character limit before network calls, and `/api/folders/ensure-tree` rejects segments >50 chars with HTTP 400 (`{ error: 'Folder name cannot exceed 50 characters' }`), surfacing human-readable messages in `App.jsx` upload toasts.
   - **Freeform Content & Search Query Bounds:** Freeform contact/support text undergoes `sanitizePlainText` to strip HTML tags, script blocks, inline handlers, and residual `<`/`>` (name ≤ 60, subject ≤ 120, message ≤ 2000). All search queries (`req.query.search`) are capped at 100 characters before regex escaping to mitigate ReDoS.
   - **Email Domain Verification & Disposable Blocklist:** Replaced static consumer-only domain allowlists with a disposable domain blocklist (`DISPOSABLE_EMAIL_ROOTS`) and real-time DNS MX record resolution (`dns.promises.resolveMx`) with a 2500ms timeout that fails open on transient network errors, welcoming legitimate corporate, university, and custom domains while repelling burner/spam addresses.
   - **Grief-Resistant Account Lockout:** In `POST /api/auth/login`, 7 consecutive incorrect password attempts lock the account for 15 minutes (`lockUntil`), returning HTTP 429. The lockout and failure counter are automatically cleared upon successful password authentication or password reset. Google OAuth logins are never blocked by password lockout.
9. **Zero-Egress CDN & Edge Cookie Security Standards:**
   - Storage transfers utilize private Backblaze B2 bucket `cloudguard-vault-b2` (`eu-central-003`) with direct browser presigned `PUT`/multipart uploads.
   - All file downloads, streaming, and thumbnails route via Cloudflare Worker `cloudguard-b2-egress` on `files.cloudguard.site` for $0/GB egress.
   - Access to `files.cloudguard.site` is protected by `HttpOnly; Secure; SameSite=None; Domain=.cloudguard.site` cookie `cg_vault_session` issued by `edgeAuth.js`.
   - The edge worker validates tenant paths (`/uploads/<userId>/`, `/thumbnails/<userId>/`) against the token payload and validates the Referer header.
   - All client `<img>` and `<video>` tags rendering `files.cloudguard.site` URLs must specify `crossOrigin="use-credentials"`.
   - Presigned GET URLs are short-lived: 300 seconds for previews/thumbnails and 60 seconds for downloads.
10. **High-Performance Document & Media Previews:**
   - Word documents (`.docx`) use client-side in-memory XML parsing via `DocxPreviewModal` (`jszip`) with a single scrollable body container.
   - Video streaming begins immediately on frame 1 using `preload="metadata"` and `onLoadedData` playback triggers (omitting `autoPlay` to avoid Chromium buffer stalls), supported by `posterUrl` thumbnails and non-blocking centered buffering spinners.
   - PDF card previews in My Files Grid View use `client/src/utils/cardPreviewGenerator.js` with same-origin `pdfjs-dist` worker bundling (`?url`). Signed access URLs are fetched as an `ArrayBuffer` (`await response.arrayBuffer()`) and loaded into PDF.js via `{ data: new Uint8Array(arrayBuffer) }`, bypassing Backblaze B2 HTTP 403 Forbidden errors triggered by unsigned HTTP Range requests. Automatic thumbnail rendering is capped at 15 MB (`file.size > 15 * 1024 * 1024`) with fallback to the styled static PDF icon, and rendered page 1 canvas WebP previews are cached in `pdfThumbnailCache`.
   - AI malware inspection caps scans at 512 MB; files above this threshold are marked `unverified`.
11. **Pricing Page HttpOnly Cookie Session Hydration & Cashfree Checkout Modal:**
   - `Pricing.jsx` dynamically resolves `API_BASE_URL` to the backend domain with `withCredentials: true` and strips invalid Bearer headers (`Bearer null`, `Bearer cookie-session`).
   - The active session is hydrated on mount via `GET /api/auth/me` (`withCredentials: true`), syncing `user` state and calling `/api/payments/subscription-status` without relying on raw JWT tokens in `localStorage`.
   - Clicking any plan opens the Order Summary modal directly for authenticated users, initiating Cashfree checkout (`cashfree.checkout({ paymentSessionId, redirectTarget: '_modal' })`) with dynamic script injection (`https://sdk.cashfree.com/js/v3/cashfree.js`). Native Android app sessions (`isCloudGuardAndroid` via `window.__CG_NATIVE_APP__` or `/CloudGuardApp/i` UA) send `mobileReturn: true` to `POST /api/payments/create-order` (also triggered by `isMobileApp: true`, `/CloudGuardApp/i` UA, or `x-cloudguard-platform: android`) and hand off to an optional native checkout bridge if exposed (`window.CloudGuardNative?.openCheckout` / `flutter_inappwebview` / `CloudGuardPayment`) while otherwise falling through cleanly to in-WebView `_modal`. Server-side native orders set Cashfree `order_meta.return_url` to `${BACKEND_URL || API_PUBLIC_URL || 'https://api.cloudguard.site'}/api/payments/mobile-return?order_id={order_id}` (`GET /api/payments/mobile-return` fires immediate `window.location.replace('cloudguard://payment-return?order_id=' + encodeURIComponent(orderId))` with a `"Return to CloudGuard"` CTA and CSP inline overrides), and `Pricing.jsx` auto-verifies `?order_id=` (with `/dashboard?order_id=` forwarding in `App.jsx`) using up to 3 `1.5s` retries before saving `cloudguard_upgrade_welcome` and navigating to `/dashboard?upgraded=true`. Scheduled downgrades show confirmation toasts and dismiss without page bounces. The sticky `/pricing` top header uses a `95%` opaque surface (`bg-white/95 dark:bg-[#0a0a0a]/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-900 z-40`) to prevent card bleed-through beneath navbar controls while keeping checkout modals (`z-50`) above.
   - In `client/src/App.jsx`, `AuthenticatedLoginRedirect` preserves internal redirect query parameters (`?redirect=/pricing...`) on `/login`, `/register`, and `/signup` for authenticated users instead of falling through to `/dashboard`.
12. **Profile Settings HttpOnly Cookie Auth, Plan State & Invoice Links:**
   - `ProfileSettings.jsx` dynamically resolves `API_BASE_URL` with `withCredentials: true` and strips invalid Bearer tokens (`Bearer null`, `Bearer cookie-session`).
   - Syncs subscription status (`GET /api/payments/subscription-status`) and history (`GET /api/payments/history`) on mount and when `cloudguard:subscription-updated` triggers.
   - Paid plans (`tier_50gb`, `tier_100gb`, `tier_200gb`) display canonical names (`Essential Vault (50 GB)`, `Pro Vault (100 GB)`, `Ultra Vault (200 GB)`), billing cycle, and expiration/renewal dates with **Change Plan** and **Cancel Subscription** (or **Resume Subscription**) controls.
   - Official invoice links in Billing History target `${API_BASE_URL}/api/payments/invoice/:orderId` in new tabs.
13. **Full-Client HttpOnly Cookie Auth & Production API_BASE_URL Alignment:**
   - `client/src/config.js` deterministically maps `API_BASE_URL` to `https://api.cloudguard.site` on all `cloudguard.site` hosts or in production builds, preventing empty-string fallbacks from breaking relative `/api/...` calls on Cloudflare Pages.
   - All client-side API requests across dashboard, photos, upload/download contexts, bin view, banners, and modals specify `withCredentials: true` (or `credentials: 'include'`) and sanitize Authorization headers so `Bearer null` / `Bearer cookie-session` is never transmitted.
   - Telemetry and quota sync routines rely on `cg_session_active` rather than raw storage tokens, maintaining live meters and banners under pure HttpOnly cookie authentication.
14. **Tenant-Isolated Sharing & Read-Only "Shared with me" / Conditional "Shared by me":**
   - `server/models/Share.js` and `server/routes/shares.js` implement viewer-only file/folder sharing (`{ itemType: 'file' | 'folder', itemId, recipientEmail }`, plus `{ folderId, fileId, email }` alias fallbacks) with `buildTenantQuery` ownership checks (`POST /api/shares`, `GET /api/shares/item/:itemType/:itemId`, `GET /api/shares/by-me`), cycle-protected non-trashed ancestor traversal, and `Share.deleteMany` cleanup on permanent purge (`server/routes/files.js`).
   - `GET /api/files/:id/access` (`server/routes/files.js`) also permits read-only shared recipient fallback (direct `file` Share or ancestor `folder` Share) while keeping shared recipients on direct Backblaze B2 presigned URLs rather than `CDN_DOWNLOAD_URL` rewrites. `GET /api/files/:id/download-url` and `GET /api/files/:id/download` return direct Backblaze B2 presigned attachment URLs without `CDN_DOWNLOAD_URL` rewriting to avoid SigV4 `SignatureDoesNotMatch` errors on sequential (`> 300 MB`) fallback downloads (`downloadHelper.js` uses hidden `rel="noopener noreferrer"` anchor triggers).
   - `GET /api/shares/folder/:folderId/download-manifest` (`server/routes/shares.js`) authorizes folder owners and shared recipients (walking non-trashed ancestors), traverses non-trashed subfolders via cycle-protected BFS, and returns `{ folderName, totalFiles, totalBytes, files }` with relative `archivePath` values and direct Backblaze B2 presigned attachment URLs.
   - Shared file previews, downloads, subfolder thumbnails (`GET /api/shares/folder/:folderId/contents`), and outbound share thumbnails (`GET /api/shares/by-me`) receive direct Backblaze B2 presigned `GetObjectCommand` URLs via `AWS_ENDPOINT` (300s for access, 3600s for thumbnails, without `CDN_DOWNLOAD_URL` rewriting) so `cg_vault_session` single-tenant path isolation stays intact.
   - `client/src/components/ShareModal.jsx`, `client/src/components/FileGridCard.jsx`, `client/src/context/DownloadContext.jsx`, `client/src/context/NotificationContext.jsx`, and `client/src/App.jsx` render **Share** actions across both Grid (`FileGridCard.jsx` `⋮` menu) and List views for individual files and folders, folder/batch ZIP downloads wired to `DownloadContext.runTrackedDownload` (auto-opening the **DOWNLOADS** tray with threshold-aware `.zip` vs sequential file-count naming across **My Files** and **Shared**), owner invite/revoke controls, inline `Users` shared badges on owned **My Files** cards/rows, a conditional **Shared with me | Shared by me** segmented toggle (hidden when `0` outbound shares) with clickable **Shared by me** file previews, a persisted **Grid / List** toggle (`cloudguard_shared_view`), multi-select emerald-outlined cards and floating action bar in Shared tabs, a viewport-clamped `createPortal` `⋮` action menu (`z-[9999]`), a strictly read-only **Shared with me** view, and a compact zero-scroll sidebar where **Monitor** renders strictly when `isAdmin === true`.
15. **Zero-Clutter In-App Share Notifications & Localhost Cookie Auth Fix:**
   - `server/models/Notification.js` stores share alerts (`recipientId`, `senderId`, `senderName`, `itemType`, `itemId`, `itemName`, `isRead`, `toastShown`, `createdAt`) with `{ recipientId: 1, createdAt: -1 }` and a 7-day MongoDB TTL index (`expireAfterSeconds: 604800`).
   - `server/routes/notifications.js` (`/api/notifications`) exposes `GET /`, `PATCH /mark-toasted`, `PATCH /read-all`, and `PATCH /:id/read` protected by `authMiddleware`, triggered non-blockingly inside `POST /api/shares` (`server/routes/shares.js`) without sending emails.
   - `client/src/context/NotificationContext.jsx` polls `GET /api/notifications` when authenticated off public/auth routes, triggers a one-time floating toast (`PATCH /mark-toasted` + `cloudguard:shares-updated`), hides `<DesktopHeaderNotificationButton />` and `<NotificationFeedList />` automatically when `unreadCount === 0`, renders mobile-only unread notifications (`sm:hidden`) inside the User Avatar dropdown + avatar badge + sidebar pill in `App.jsx`, and coordinates mutual closing across Upload/Download/Bell/Avatar trays (`cloudguard:user-menu-opened`, `cloudguard:notification-tray-opened`).
   - `App.jsx` exempts `/api/notifications`, `/api/payments/`, `/api/auth/`, and `storage-stats` from global 401 logout redirects, `SubscriptionAlertBanner.jsx` checks session validity cleanly, and `server/utils/edgeAuth.js` detects `localhost`/`127.0.0.1` requests (`isLocalhostRequest`) to issue host-only `secure: false; sameSite: 'lax'` cookies locally while preserving `.cloudguard.site` production cookies.
16. **ZIP Archive Viewer, Shared-with-Me Vault Gating & Lifecycle Fixes:**
   - `client/src/components/ZipArchivePreview.jsx` provides hierarchical client-side `JSZip` archive exploration (`currentPath` folder tree synthesizing implicit directories, clickable breadcrumbs, relative search results) with zip-bomb limits (`1,000` max entries, `500 MB` cumulative declared size, `100 MB` per-entry declared/decompressed check, no nested inline `.zip` preview), `PK` magic-byte verification, `GET /api/files/:id/stream-zip` (`server/routes/files.js`, zero-RAM S3 pipe capped at `50 MB`), and `DownloadContext.recordBlobDownload` integration for extracted file downloads in `HeaderDownloadButton`.
   - `checkRecipientShareAccess` (`server/routes/shares.js` and `server/routes/files.js`) gates `past_due` and expired recipients (`403`) across incoming share routes while preserving beta accounts (`plan === 'free'`, `subscription.status === 'active'`, `trialExpiresAt === null`), paired with a locked upgrade card in `App.jsx`.
   - `DELETE /api/auth/account` (`server/routes/auth.js`) and `ProfileSettings.jsx` enforce bounded purge cleanup and immediate client session reset; `TrialBanner.jsx` hides duplicate trial banners when `trialAlreadyUsed` or expired; `Pricing.jsx` labels used/ended trials cleanly (`Trial Already Used` / `Trial Ended`); and `App.jsx` / `folderUpload.js` synchronously capture `e.dataTransfer.files` and `webkitGetAsEntry()` before async work during drag-and-drop.
17. **Smart Duplicate & Large-File Cleaner (`GET /api/files/cleaner`, `StorageCleanerModal.jsx`, `cryptoHelper.js`):**
   - `client/src/utils/cryptoHelper.js` calculates device-aware SHA-256 digests (`50 MB` full-hash cap on mobile/low-RAM `deviceMemory <= 4`, `250 MB` full-hash cap on desktop, falling back to a `10 MB` slice above threshold without returning `null` due to size), awaited by `UploadContext.jsx` across single-PUT and multipart uploads.
   - `server/models/File.js` stores indexed `sha256` digests alongside `size`, normalized and persisted early during `POST /api/files/finalize-upload` (`server/routes/files.js`) before Gate 0, `>512 MB`, AI-timeout `unverified`, or idempotency early returns.
   - `GET /api/files/cleaner` (mounted above `/:id` routes in `server/routes/files.js`, scoped via `buildTenantQuery`) performs two-pass duplicate grouping across `'clean'` and `'unverified'` active files—Pass 1 by composite `${sha256}::${size}` and Pass 2 fallback by `{ normalizedName, size }` for legacy unhashed/mixed-hash files (sorted by `reclaimableBytes` desc, copies oldest-first)—fetches top 15 largest files, and resolves folder breadcrumb paths (`folderName`, `folderPath`).
   - `client/src/components/StorageCleanerModal.jsx` (fetched strictly on modal open without auto-refresh polling) provides **Exact Duplicates** (pre-selecting newer copies while marking oldest `Original (Keep)`) and **Largest Files** tabs routing safely through `POST /api/files/delete-batch` (`isTrash: true`).
18. **Public Expiring Share Links, Encrypted Request Files & Security Remediation (`shares.js`, `drops.js`, `files.js`, `folders.js`, `payments.js`, `auth.js`):**
   - `ShareLink.js`, `server/routes/shares.js`, `ShareModal.jsx`, and `PublicShareView.jsx` implement expiring public `/s/:token` links (file & folder, TTL auto-cleanup, IP-rate-limited PIN unlock with masked names, `>300 MB` sequential download + cancel, blocking `pending_scan`, `threat_purged`, and `unverified` risky executables).
   - `DropRequest.js`, `server/routes/drops.js`, `RequestFilesModal.jsx`, and `PublicDropView.jsx` implement expiring `/drop/:token` external file requests with `HeadObjectCommand` actual-byte checks, EICAR/AI scanning, fail-secure `'unverified'` classification on AI timeouts, atomic `User` quota reservation (`403`), and atomic `DropRequest` `maxFiles` slot reservation (`410`) with B2/DB rollback.
   - `server/routes/files.js` and `folders.js` enforce atomic `reserveUserStorageQuota`, multipart S3 key ownership (`buildTenantQuery` + `file.s3Key === s3Key` + `pending_scan`), `ObjectId.isValid` guards (`400`), download security status checks (`403`), and `buildTenantQuery` scoping on restore/move/rename.
   - `server/routes/payments.js` and `ProfileSettings.jsx` enforce `auth` + tenant ownership on invoice endpoints (`GET /api/payments/invoice/:orderId` generates a zero-dependency wrapped A4 PDF 1.4 binary via `buildInvoicePdfBuffer` paired with a direct `<a download>` anchor in `ProfileSettings.jsx`), mandatory Cashfree webhook HMAC-SHA256 `crypto.timingSafeEqual` verification (`401`), and `server/routes/auth.js` locks 2FA `jwt.verify` to `{ algorithms: ['HS256'] }`.
19. **Sidebar `Tools` Pills, `/security` Trust Page & Mobile Landing Header (`App.jsx`, `SecurityTrust.jsx`, `RouteSeo.jsx`, `Footer.jsx`, `LandingPage.jsx`):**
   - `client/src/App.jsx` renders **Clean Up Storage** and **Request Files** under a collapsible `Tools` label using the `h-10 px-3.5 rounded-full` pill styling of `Recent`/`Bin` while leaving `Vault Plan` (`SidebarUpgradeCard`) in its original position and styling.
   - `client/src/pages/SecurityTrust.jsx` (`/security`, registered in `App.jsx`, `RouteSeo.jsx`, and `Footer.jsx`) accurately presents HTTPS/TLS 1.3 in transit, AES-256 server-side encryption at rest, AI malware defense, 2FA/link controls, and DPDP Act, 2023 privacy safeguards.
   - `client/src/pages/LandingPage.jsx` groups **Pricing** and **LOGIN** in a right-aligned `ml-auto flex items-center gap-3 sm:gap-5 shrink-0` cluster with `px-4 sm:px-6 lg:px-8` header padding to prevent brand collision on narrow mobile screens.
20. **Immediate File Rename UI Sync & Access Cache Eviction (`server/routes/files.js`, `client/src/utils/accessUrlCache.js`, `client/src/App.jsx`):**
   - `handleFileRename` (`PATCH/PUT /api/files/:id/rename`) updates both `file.name` and `file.originalName` under `buildTenantQuery` scoping and returns `{ success: true, file, name: file.name }`.
   - `client/src/utils/accessUrlCache.js` exports `evictCachedAccessUrl(fileId)` to remove stale entries from `accessCache` and `inFlightPrefetches`.
   - `handleRenameFileSubmit` (`client/src/App.jsx`) guards duplicate submits with `isRenamingFile`, patches `files`, `fileDetailsTarget`, and `previewFile` synchronously in-place on `200 OK`, clears both local `accessUrlCache` and `evictCachedAccessUrl(targetId)`, shows `"File renamed"`, and dispatches `cloudguard:files-updated`.
21. **Smart TV & Chromium 87+ Compatibility (`client/vite.config.js`, `client/index.html`, `client/src/components/ZipArchivePreview.jsx`, `client/src/main.jsx`):**
   - `client/vite.config.js` sets `build.target` to `['chrome87', 'edge88', 'firefox78', 'safari14']` without legacy multi-bundle bloat.
   - `client/index.html` defines a lightweight `<head>` guard polyfilling `Promise.withResolvers` when missing; `client/src/components/ZipArchivePreview.jsx` dynamically imports `pdfjs-dist` on PDF preview open so boot routes never load PDF.js.
   - `client/src/main.jsx` wraps `<App />` in a root `ErrorBoundary` rendering a dark-mode fallback card (`"Unable to render on this browser"`) with a link to `https://cloudguard.site`.
22. **Active Device Sessions & Remote Logout (`User.js`, `sessionHelper.js`, `middleware/auth.js`, `routes/auth.js`, `ProfileSettings.jsx`):**
   - `server/models/User.js` stores capped `sessions` (`$slice: 15`) created via `server/utils/sessionHelper.js` (`parseClientDevice` prioritizing `cf-connecting-ip` with allow-listed browser/OS parsing plus `CloudGuardApp` Android/iOS detection; `createAndPruneSession` using `crypto.randomUUID()`).
   - `server/routes/auth.js` embeds `sid` into all 7-day JWTs (excluding 5-min 2FA `tempToken`), scopes `POST /logout` to the verified `sid` (or increments `tokenVersion` for legacy tokens), revokes other sessions on authenticated password updates (`PUT /password`, `POST /change-password`) while re-issuing the active browser's session/cookies/token, clears `sessions: []` on forgot-password resets, and exposes `GET /api/auth/sessions`, `POST /api/auth/sessions/revoke-others`, and `DELETE /api/auth/sessions/:sessionId`.
   - `server/middleware/auth.js` mandates matching `decoded.sid` in `dbUser.sessions` and throttles non-blocking `lastActiveAt` updates (`> 5 min`), while `ProfileSettings.jsx` renders **Active Sessions & Devices** with silent focus/visibility/15s polling, `401` expiry redirect, token sync, and `revokingOthersLockRef` double-click protection.
23. **Fail-Fast 500 MB Archive Preview Guard (`server/routes/files.js`, `client/src/components/ZipArchivePreview.jsx`):**
   - `GET /api/files/:id/stream-zip` rejects files with `Number(file.size) > 500 * 1024 * 1024` immediately with HTTP `413` before initiating any Backblaze B2 S3 stream (`MAX_ZIP_PROXY_BYTES`).
   - `ZipArchivePreview.jsx` suppresses auto-loading, `/stream-zip`, and the **Load Archive Contents** button above `500 MB`, immediately rendering the formatted archive size notice alongside **Download .ZIP**.
24. **Capacitor Android App Initialization (`server/server.js`, `client/capacitor.config.json`, `client/android/`, `client/src/main.jsx`, `client/src/App.jsx`, `client/src/pages/AuthPage.jsx`):**
   - `server/server.js` appends `'https://localhost'`, `'http://localhost'`, and `'capacitor://localhost'` to `ALLOWED_ORIGINS` without modifying existing web origins or `HttpOnly` cookie sessions.
   - `client/capacitor.config.json` (`appId: "site.cloudguard.app"`, `androidScheme: "https"`) + `@capacitor/core`, `@capacitor/cli`, and `@capacitor/android` power the native Android wrapper at `client/android/`.
   - Strictly gated by `Capacitor.isNativePlatform()`, `client/src/main.jsx` and `client/src/App.jsx` target `VITE_API_URL || 'https://api.cloudguard.site'` for Axios and relative `/api/` `fetch()` calls, and `AuthPage.jsx` (`persistAuthSession`) + `App.jsx` (`OTPVerification`) store real JWTs in `localStorage` for `Authorization: Bearer` headers on native WebView.
