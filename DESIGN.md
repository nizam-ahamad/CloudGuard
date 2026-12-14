# CloudGuard System & UI/UX Design Specification 📐

> [!IMPORTANT]
> ### 🚨 LIVING ARCHITECTURE DOCUMENT
> **Any AI model or developer modifying features, UI workflows, API endpoints, or data pipelines in this repository MUST update `PROJECT_CONTEXT.md` and this document before committing.** Keep documentation aligned with the actual code at all times. Do not alter the public `README.md`.

---

## 1. Zero-EC2-Load Media Pipeline & Data Flow

CloudGuard is engineered from the ground up to protect backend EC2 host resources (CPU, RAM, network bandwidth, and disk I/O) by delegating compute-heavy operations to the user's browser and offloading file transfers directly to Backblaze B2 object storage.

```mermaid
flowchart TD
    subgraph Client["Client Browser (React 19)"]
        Upload["File Selected for Upload"]
        ThumbGen["thumbnailHelper.js<br/>(320px WebP / JPEG Canvas)"]
        HEIC_Pre["heicDecoder.js / heicWorker.js<br/>(WASM off-thread)"]
        CardGen["cardPreviewGenerator.js<br/>(PDF.js / 2KB Range / Frame)"]
        DocxModal["DocxPreviewModal<br/>(Client-side JSZip, Single Scrollbar)"]
        Lightbox["FilePreviewModal.jsx<br/>(Frame-1 Video + 25-Item LRU)"]
    end

    subgraph EC2["EC2 Backend Gateway (Node.js/Express)"]
        Presign["/api/files/:id/access<br/>(AWS SDK Presigner + Edge Cookie)"]
        Finalize["/api/files/finalize-upload<br/>(Stores thumbnailKey in MongoDB)"]
        PhotosAPI["/api/photos<br/>(Returns Presigned Thumbnails)"]
        EdgeAuth["server/utils/edgeAuth.js<br/>(cg_vault_session HMAC Cookie)"]
    end

    subgraph Edge["Cloudflare Worker (files.cloudguard.site)"]
        CFWorker["cloudguard-b2-egress<br/>($0/GB Egress + Tenant Isolation)"]
    end

    subgraph B2["Backblaze B2 Object Storage (eu-central-003)"]
        B2_Files[("uploads/{userId}/{s3Key}")]
        B2_Thumbs[("thumbnails/{userId}/{thumbKey}")]
    end

    Upload --> ThumbGen
    ThumbGen -. HEIC .-> HEIC_Pre
    ThumbGen -->|Base64 Data URI| Finalize
    Upload -->|Direct Presigned PUT| B2_Files
    Finalize -->|Store Thumbnail WebP| B2_Thumbs

    Lightbox -->|Request Access URL| Presign
    Presign -->|Presigned GET URL + Cookie| Lightbox
    Lightbox -->|Streaming GET with cg_vault_session| CFWorker
    CFWorker -->|Zero-Egress Fetch| B2_Files

    CardGen -->|Batch Thumbnail Lookup| PhotosAPI
    PhotosAPI -->|Presigned WebP URLs| CardGen
    CardGen -->|Direct WebP Fetch with cg_vault_session| CFWorker
    CFWorker -->|Zero-Egress Fetch| B2_Thumbs
```

### 1.1 Upload-Time Client Thumbnail Generation
- When a user uploads images or videos, `client/src/utils/thumbnailHelper.js` generates a compact, high-DPI thumbnail (<40 KB, 320px max dimension) in WebP or JPEG format directly on a client `<canvas>`.
- For Apple HEIC/HEIF images, `thumbnailHelper.js` dynamically invokes the WebAssembly-based `heicDecoder.js` to unpack image frames before downscaling.
- When the upload completes, the client submits the thumbnail base64 data URI to `/api/files/finalize-upload`.
- The Node.js server streams this small buffer directly to `thumbnails/{userId}/` in Backblaze B2 and saves `thumbnailKey` on the `File` document.
- **Zero EC2 CPU cycles** are spent resizing images or transcoding video during uploads.

### 1.2 Direct Presigned Storage Transfers & Zero-Egress CDN (`cloudguard-b2-egress`)
- Files are uploaded directly to the private Backblaze B2 bucket (`cloudguard-vault-b2`, `eu-central-003`) via browser-direct presigned `PUT` (< 25 MB) and 6-stream multipart chunked uploads (≥ 25 MB) generated via `@aws-sdk/s3-request-presigner`.
- **Adaptive 10–16 MB Multipart Chunking:** Files < 250 MB use 10 MB chunks; files 250 MB to < 1 GB use 12 MB chunks; files ≥ 1 GB use 16 MB chunks (6 concurrent × 16 MB = 96 MB active RAM cap), maintaining steady mobile throughput and avoiding 5G socket stalls.
- **Strict Tenant Folder Ownership Verification:** Both `POST /api/files/presigned-url` and `POST /api/files/multipart/init` strictly verify folder ownership via `Folder.findOne(buildTenantQuery(userId, { _id: folderId, isTrash: { $ne: true } }))`. If a truthy `folderId` is passed that does not exist or does not belong to `userId`, the request is immediately rejected with HTTP 404 before presigning or creating pending database records.
- **Zero-Egress CDN Edge:** Downstream downloads, video streaming, and thumbnail requests are proxied through a custom Cloudflare Worker (`cloudguard-b2-egress` on `files.cloudguard.site`).
- Leveraging the Cloudflare Bandwidth Alliance with Backblaze B2, this architecture provides **$0/GB egress costs** while globally edge-caching media assets.
- Video streaming uses HTTP 206 Range requests served directly by the CDN edge without touching the EC2 backend.

### 1.3 Presigned URL Caching & In-Flight Deduplication
- **`accessUrlCache.js`:** Caches presigned access URLs for 25 minutes with in-flight Promise deduplication (`inFlightPrefetches`). Concurrent requests for the same file coalesce into a single HTTP round-trip.
- **`FilePreviewModal.jsx`:** Employs a bounded 25-item session LRU cache (`previewLruCache`). When the 26th item enters the cache, the oldest entry is evicted and its temporary `blob:` URL is immediately destroyed via `URL.revokeObjectURL()`.

### 1.4 Off-Thread WebAssembly HEIC Decoding (`heicWorker.js` & `heicDecoder.js`)
- **Off-Thread Execution:** Apple HEIC/HEIF files are decoded inside a dedicated Web Worker (`client/src/workers/heicWorker.js`) using `libheif-js/wasm-bundle` WebAssembly, eliminating UI main-thread freezing and click stutter.
- **Single-Worker Priority Queuing:** The queue manager (`client/src/utils/heicDecoder.js`) prioritizes the visible slide (`priority: 'high'`) above background neighbor preloads (`priority: 'low'`). High-priority jobs jump directly to the head of the pending queue.
- **2048px Max-Edge Dimension Cap:** Decoded canvas outputs are capped at a maximum edge of 2048px (using `OffscreenCanvas` where available). This prevents mobile Safari/Chrome tab crashes and out-of-memory (OOM) errors.
- **Active-Job Abort (Terminate & Respawn):** Because synchronous WebAssembly decoding cannot be interrupted via JavaScript events, switching slides while a heavy HEIC decode is active triggers `worker.terminate()` and instantly spawns a clean replacement worker (`respawnWorker()`). The new slide begins decoding with 0ms delay.
- **Bulletproof `settle()` Guard:** A closure-scoped guard ensures that each job invokes its resolution or rejection callback exactly once, guaranteeing that timers, event listeners, and queue references are cleared without memory leaks.
- **Watchdog Timer:** A 15-second hard timeout begins the moment a job is enqueued, guaranteeing that an unresponsive file can never permanently deadlock the queue.
- **Eager WASM Worker Pre-Warming:** `warmupHeicWorker()` is triggered as soon as the media lightbox opens, compiling the WebAssembly module in the background so the first HEIC image renders without initialization latency.

### 1.5 Instant Frame-1 Video Streaming & Stream Teardown (`PreviewVideo`)
- In `FilePreviewModal.jsx`, video players wrap an HTML5 `<video>` element with instant frame-1 playback and defensive stream abort logic.
- **Instant Frame-1 Playback:** Configured with `preload="metadata"` and intentionally omits the HTML `autoPlay` attribute. This allows Chromium and WebKit browsers to parse video headers and trigger `.play()` on `onLoadedData` as soon as the first frame is decoded, completely avoiding Chrome's 50+ MB pre-buffering stalls (`HAVE_ENOUGH_DATA`).
- **Thumbnail Poster & Non-Blocking Buffering:** Accepts `posterUrl` (using the 320px WebP thumbnail fallback) and manages an internal `isBuffering` state with a centered, non-blocking spinner (`pointer-events-none`) so the user receives immediate visual feedback while frame 1 decodes.
- **Defensive Stream Teardown:** Upon slide change or modal unmount, the component pauses playback, strips the `src` attribute, and invokes `.load()`. This immediately halts network buffering and releases browser network sockets.

### 1.6 Client-Side Card Preview Generator (`cardPreviewGenerator.js`)
- **Viewport-Gated Lazy Rendering:** Grid cards only request visual previews when visible within the viewport.
- **Concurrency Throttling:** Capped at a maximum of 2 concurrent worker tasks (`MAX_CONCURRENT_JOBS = 2`) to maintain a constant 60fps UI scrolling rate.
- **60-Item Bounded LRU:** Previews are cached in a 60-item LRU map with automatic `URL.revokeObjectURL()` on eviction.
- **B2 Thumbnail Reuse:** Photos and videos check `mediaThumbnailMap` (populated via `/api/photos`) first, loading existing 320px `.webp` thumbnails rather than downloading full-size originals.
- **PDF Previews:** First-page canvas rendering executed in-browser via `pdfjs-dist`.
- **Text & Code Previews:** Fetches strictly the first 2 KB via an HTTP Range request (`bytes=0-2047`) and displays real syntax snippets.
- **Video Fallbacks:** For videos lacking pre-generated thumbnails, a temporary hidden video element loads metadata only (`preload="metadata"`), captures a frame at `0.1s` onto an offscreen canvas, and immediately unloads the stream.

### 1.7 Single-Scrollbar Client-Side Word Document Previews (`DocxPreviewModal`)
- **Client-Side In-Memory XML Extraction:** Microsoft Word `.docx` documents unpack directly in the client browser using `jszip`, extracting and formatting `word/document.xml` into clean semantic HTML without uploading or sending files to any third-party conversion API.
- **Single Global Modal Scrollbar Standard:** Conforms strictly to CloudGuard's single-scrollbar rule: the outer modal card maintains `flex flex-col max-h-[90vh] overflow-hidden` with a fixed header (`shrink-0`) and single scrollable body container (`flex-1 overflow-y-auto`). Inner document sheets expand naturally without nested scrollbars (`max-h-*` and `overflow-y-auto` removed).

---

## 2. Security & Access Architecture: Zero-Trust vs. E2EE

CloudGuard couples **server-side AES-256 encryption at rest** with **Zero-Trust per-request access control**, consciously avoiding client-side zero-knowledge end-to-end encryption (E2EE):

1. **AES-256 Encryption at Rest:** All objects stored in Backblaze B2 are encrypted at rest using industry-standard AES-256.
2. **TLS 1.3 in Transit:** All client, edge (Cloudflare), and backend communications enforce modern TLS 1.3 cryptography.
3. **Zero-Trust Ephemeral Access Control:** Direct object access requires authenticated, time-bounded HMAC-SHA256 presigned URLs issued by the Node.js API gateway (`/api/files/:id/access` and `/api/photos`). Every request enforces tenant ownership (`tenantQuery.js`), rate limiting (`rateLimiter.js`), and subscription status checks.
4. **Intentional Non-Zero-Knowledge Design:** Blind client-side zero-knowledge encryption prevents server-side static file analysis. CloudGuard operates a real-time AI security microservice (FastAPI + Random Forest PE classifier + Abuse.ch threat feed verification) to detect and quarantine malware prior to permanent storage. Server-side AES-256 enables automated malware scanning and secure password recovery while maintaining high data confidentiality.

### 2.1 TOTP Two-Factor Authentication (2FA) Architecture & Workflow
CloudGuard incorporates opt-in Time-Based One-Time Password (TOTP) two-factor authentication compatible with Google Authenticator, Apple Passwords, Authy, and 1Password:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Client as Client (React 19)
    participant API as EC2 Backend (/api/auth)
    participant DB as MongoDB

    Note over User,DB: 2FA Setup Flow (Profile Settings)
    User->>Client: Click "Enable 2FA"
    Client->>API: POST /api/auth/2fa/setup (Bearer Token)
    API->>API: otplib.generateSecret() + qrcode.toDataURL()
    API-->>Client: { qrCodeUrl, manualKey }
    Client->>User: Display QR Code + Manual Key
    User->>Client: Enter 6-digit TOTP code
    Client->>API: POST /api/auth/2fa/verify-setup { secret, code }
    API->>API: Validate code + Encrypt secret (AES-256-GCM) + Hash 8 Backup Codes (bcrypt)
    API->>DB: Save twoFactorEnabled=true, encrypted secret, hashed backup codes
    API-->>Client: { success: true, backupCodes: [XXXX-XXXX x8] }
    Client->>User: Display Recovery Backup Codes Modal (Copy / Download .txt)

    Note over User,DB: 2FA Login Challenge Flow
    User->>Client: Submit Email/Password or Google Login
    Client->>API: POST /api/auth/login or /api/auth/google
    API->>API: Credentials valid & user.twoFactorEnabled === true
    API-->>Client: { requires2FA: true, tempToken (5m TTL), email }
    Client->>User: Display 2FA Challenge View (TOTP or Backup Code)
    User->>Client: Enter 6-digit code or XXXX-XXXX backup code
    Client->>API: POST /api/auth/2fa/verify-login { tempToken, code }
    API->>API: Verify tempToken (2fa_pending) + Verify TOTP / match hashed backup code
    alt Backup Code Used
        API->>DB: Atomic splice removal of used backup code
    end
    API-->>Client: { success: true, token (7d session), user }
    Client->>User: Authenticate session & redirect to dashboard
```

- **Setup Flow:** Protected via `authMiddleware`. Generates a base32 secret and QR code data URL. The user scans the code and confirms with a 6-digit code. Upon verification, 8 recovery codes are generated, hashed with bcrypt, and returned to the client once.
- **Login Flow:** When 2FA is active, initial login returns `{ requires2FA: true, tempToken, email }`. The client switches to the 2FA challenge screen. Verification issues the standard 7-day JWT session token.
- **Disable Flow:** Requires account password confirmation (or current TOTP / backup code for passwordless OAuth accounts). Erases secret and backup codes from database.
- **Autofill & Paste Hardening:** Critical verification inputs (Disable 2FA confirmation and Danger Zone account erasure) use masked text inputs (`type="text"` with `WebkitTextSecurity` and accessible `Eye` / `EyeOff` visibility toggle) rather than `type="password"`. This completely eliminates browser saved-credential popups and Chrome's "Suggest strong password" injection while retaining password masking. Inputs initialize with `readOnly` (removed on focus/interaction) and enforce strict paste/drop prevention (`onPaste`, `onDrop`) to require deliberate manual confirmation. Modals mount via `createPortal(..., document.body)` with `fixed inset-0 w-screen h-[100dvh] z-[9999]` and background page scroll locking, ensuring full-viewport backdrop blur without container clipping. Mobile layout ensures full-width action buttons and responsive stacking.

### 2.2 CDN Edge Authentication (`cg_vault_session`) & Tenant Path Isolation
To protect file downloads and media streaming on `files.cloudguard.site` against logged-out URL sharing, hotlinking, and unauthorized access, CloudGuard enforces edge session authentication:
- **`HttpOnly` Edge Cookie:** `server/utils/edgeAuth.js` issues `cg_vault_session` cookie via `attachVaultEdgeCookie(res, userId)`. In production environments (`cloudguard.site`), the cookie is signed and scoped with `{ httpOnly: true, secure: true, sameSite: 'none', domain: '.cloudguard.site', path: '/', maxAge: 86400000 }`.
- **HMAC-SHA256 Token Payload:** `${userId}.${exp}.${hmacHex}` generated with `CDN_EDGE_SECRET || JWT_SECRET`.
- **Cloudflare Worker Edge Enforcement (`cloudguard-b2-egress`):** The edge worker intercepts requests on `files.cloudguard.site`, validates the HMAC signature, and checks that the requested path starts with `/uploads/<userId>/` or `/thumbnails/<userId>/` matching the authenticated `userId`. Requests from cross-tenant users or unauthenticated clients are rejected with HTTP 403 Forbidden.
- **Media Cross-Origin Authentication:** Client `<img>` and `<video>` tags rendering `files.cloudguard.site` URLs pass `crossOrigin="use-credentials"` so edge session cookies are attached across subdomains (`cloudguard.site` -> `files.cloudguard.site`).
- **Short-Lived S3 Presigned GET URLs:** Presigned GET URLs generated via `@aws-sdk/s3-request-presigner` are reduced to 300 seconds for previews/thumbnails and 60 seconds for downloads.

---

## 3. UI/UX & Layout Architecture

```mermaid
graph TD
    Root["Dashboard Container (Single Page Scrollbar)"]
    
    subgraph ViewSection["View Hierarchy (My Files / Recents / Bin)"]
        FoldersSec["FOLDERS (Top Section)"]
        FilesSec["FILES (Bottom Section)"]
    end
    
    subgraph FoldersLayout["Folders Container"]
        FolderGrid["Folder Grid Cards (bg-white dark:bg-zinc-800)"]
        FolderList["Folder List Rows"]
    end
    
    subgraph FilesLayout["Files Container"]
        FileGrid["FileGridCard (Visual Previews + Document Sheet)"]
        FileList["File Table Rows (Desktop table / Mobile card)"]
    end

    Root --> FoldersSec
    Root --> FilesSec
    FoldersSec --> FolderGrid
    FoldersSec --> FolderList
    FilesSec --> FileGrid
    FilesSec --> FileList
```

### 2.1 Strict Section Separation: `FOLDERS` vs. `FILES`
Across **My Files**, **Recents**, and **Bin**, items are strictly partitioned into two separate visual sections:
1. **`FOLDERS` Section:** Always rendered at the top of the view.
2. **`FILES` Section:** Always rendered below the folders section.
Folders and files are **never intermixed** in a single sorting container.

### 2.2 Unified Grid & List Views
- **Global View Toggle:** The Grid/List view toggle switches the presentation of both `FOLDERS` and `FILES` simultaneously.
- **Desktop vs. Mobile Table Behavior:** In List view, files render as a semantic HTML `<table>` on desktop (`min-w-[800px]`), but seamlessly switch to touch-friendly card rows on mobile (`flex flex-wrap md:table-row`).

### 2.3 Unified Color Identity: Emerald Selection Styling
CloudGuard standardizes all item selection states across all tabs (**Photos**, **My Files**, **Recents**, **Bin**) to an `emerald-500` green theme:
- **Card/Row Border:** `border-emerald-500 ring-2 ring-emerald-500`
- **Background Highlight:** `bg-emerald-500/10 dark:bg-emerald-500/15`
- **Checkbox:** `bg-emerald-500 border-emerald-500 text-white`
- Blue selection styling is deprecated and prohibited across file and folder components.

### 2.4 Action Menus (`⋮`) & Stacking Context
- **Always-Visible Action Buttons:** The three-dots menu button (`⋮`) remains visible at all times (`opacity-100`) on both desktop and mobile across all file types (images, videos, PDFs, documents, archives).
- **Desktop Hover Checkboxes:** Checkboxes on desktop hide until hovered or selected (`opacity-0 group-hover:opacity-100`), while remaining persistently visible on touch/mobile devices (`opacity-100`).
- **Stacking Context Isolation:** Cards with an active open menu receive `relative z-50`, while unselected or inactive cards remain `relative z-0`. This guarantees that dropdown action menus always render cleanly above adjacent cards and buttons.

### 2.5 Single Global Page Scrollbar Standard
- **Prohibition of Nested Scrollbars:** File and folder list containers must never use `overflow-y-auto`, `overflow-y-scroll`, or arbitrary viewport height formulas (`h-[calc(...)]`).
- **Mobile Container Rule:** List containers use `overflow-visible md:overflow-x-auto`. Under W3C specifications, pairing `overflow-x: auto` with `overflow-y: visible` causes browsers to compute `overflow-y: auto`, trapping touch scrolling on mobile cards. By applying `overflow-visible` on mobile (< `md`), the inner scroll container is completely eliminated.
- **Global Document Scroll:** `html { overflow-y: auto; overflow-x: clip }` in `client/src/index.css` acts as the single application-wide vertical scroll controller. Outer containers use `overflow-x: clip` rather than `overflow-x: hidden` to prevent creating unintended scroll containers that break `position: sticky`. Local scrolling is strictly reserved for self-contained pop-up modals, dialogs, and slide-out drawers.

### 2.6 Route-Aware SEO & Dynamic Metadata Architecture
In single-page applications, static `<meta name="robots">` and `<link rel="canonical">` tags in `index.html` can inadvertently cause private authenticated routes to be crawled or lead to duplicate content penalties on public pages. CloudGuard implements a dynamic route listener in `client/src/App.jsx`:
- **Public Routes (`/`, `/pricing`, `/privacy`, `/terms`, `/refund`, `/contact`):** Set self-referencing canonical (`https://cloudguard.site{pathname}`) and `<meta name="robots" content="index, follow" />`.
- **Private & Utility Routes (`/dashboard`, `/login`, `/monitor`, `/reset-password/*`):** Set fallback canonical (`https://cloudguard.site/`) and `<meta name="robots" content="noindex, nofollow" />`, preventing search crawlers from indexing private vaults, administrative dashboards, or transient authentication screens.

### 2.7 Scrollbar-Free Sticky Legal Documentation TOC Layout
On long-form legal pages (`PrivacyPolicy.jsx` and `TermsOfService.jsx`), the left `"On This Page"` navigation sidebar maintains consistent viewport-level pinning with zero inner scrollbars:
- **Ancestor Overflow Standard:** Outer layout containers and base elements use `overflow-x: clip` rather than `overflow-x: hidden`. In CSS specifications, `overflow-x: hidden` establishes a block-formatting/scroll context that detaches child `position: sticky` elements from the viewport once scrolled past shallow thresholds.
- **Unconstrained Pinning:** The two-column grid uses `items-start`, while the left `<aside>` uses `lg:sticky lg:top-20 lg:self-start`. It stretches alongside the right content cards through the entire document length (down to Section #8 on Privacy, Section #11 on Terms).
- **Zero Inner Scrollbars:** All inner scrollbars (`overflow-y-auto`, `max-h-*`) are completely eliminated from the sidebar. Compact vertical geometry (`p-4` card padding, `space-y-0.5` link intervals, `py-1.5` link padding, `space-y-3` aside spacing, and `py-2.5` compact action buttons) guarantees that all 8 Privacy items and 11 Terms items fit comfortably within a ~600px viewport height without clipping.
- **Header Offset Alignment:** Target section cards employ `scroll-mt-24` (96px) to ensure smooth scrolling that leaves comfortable visual headroom below the sticky top navigation bar.

### 2.8 Defense-in-Depth Input Sanitization & Character Architecture
To protect against MongoDB NoSQL operator injection, ASCII control-character corruption, stored XSS, HTML injection, and filesystem traversal, CloudGuard enforces strict perimeter sanitization and granular field validation:
- **Global NoSQL & Control-Byte Stripping:** Centralized `globalSanitizeMiddleware` recursively scans `req.body`, `req.query`, and `req.params`. Any object keys beginning with `$` or containing `.` are stripped before reaching route controllers. Non-printable ASCII control characters (`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]`) and null bytes (`\0`) are eliminated from string values.
- **Strict Credential Exemption:** Sensitive authentication fields (`password`, `currentPassword`, `newPassword`, `credential`, `tempToken`, `token`) are strictly excluded from character stripping so raw symbols (e.g. `<`, `>`, `&`, `$`, `@`) pass unaltered to bcrypt hashing functions.
- **Display Name Policy:** Enforces string length between 2 and 60 characters, rejecting `< > { } [ ] ;` and script tags. The client Display Name input in `ProfileSettings.jsx` applies `maxLength={60}` and reactive regex stripping on change for immediate user feedback.
- **Vault Item Name Constraints:** Files and folders are validated via `validateVaultItemName` (length 1..120), rejecting `.` / `..`, control characters, and filesystem-breaking symbols `[<>:"/\\|?*]`.
- **Freeform Content & Search Query Bounds:** Freeform contact/support text is sanitized via `sanitizePlainText` (name ≤ 60, subject ≤ 120, message ≤ 2000), stripping complete script blocks, style tags, HTML markup, and event handlers. All search queries are capped at 100 characters before regex escaping to prevent ReDoS.

### 2.9 Mobile Preview Modal Geometry, 25-Min Signed-URL Prefetch Cache & Video Poster Wiring
- **Mobile Preview Header Truncation & Pinned Controls:** Preview modal headers (`DocxPreviewModal` and `UnifiedFilePreviewModal` in `client/src/App.jsx`, and media Lightbox in `client/src/pages/PhotosView.jsx`) prevent header clipping and button collision on narrow mobile viewports (`360px`–`393px`). Outer overlays enforce `fixed inset-0 z-50 w-screen max-w-full overflow-x-hidden`, and inner containers enforce `w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col`. The top header row uses `flex items-center justify-between gap-2 sm:gap-3 w-full max-w-full px-3 sm:px-4 py-3 border-b border-white/10 shrink-0`, with the title wrapper styled as `flex items-center gap-2 min-w-0 flex-1 overflow-hidden` and title text styled as `block min-w-0 flex-1 truncate text-sm sm:text-base font-medium text-white` with `title={originalName || name}` tooltip. Action buttons are grouped in a dedicated right container (`flex items-center gap-2 shrink-0`) rendering both Download and Close (`X`) buttons, ensuring they are never pushed off-screen or shrunk by long filenames.
- **Unified Video Thumbnail Posters & Single Centered Loader:** Video previews in My Files and Photos render instant blurred preview thumbnails (`filter blur-sm opacity-60 object-contain`) and `poster={thumbnailUrl}` while streaming URLs resolve or videos buffer. Duplicate secondary loaders below the viewport are removed, ensuring at most ONE centered spinner (`Loader2 animate-spin`) is shown while buffering, which clears immediately when media playback begins (`onLoadedData`, `onCanPlay`, `onPlaying`, `onLoad`).
- **Server Presigned Thumbnail Generation:** `GET /api/files` (`router.get('/')`) includes `thumbnailKey` in its projection and signs 5-minute WebP thumbnail access URLs (rewritten via `process.env.CDN_DOWNLOAD_URL` if configured), attaching `thumbnailUrl` to file records in both file listings and `GET /api/files/:id/access` for seamless poster parity between My Files and Photos.
- **Module-Level 25-Minute Signed URL Cache:** In `App.jsx` and `PhotosView.jsx`, `accessUrlCache` maintains a 25-minute TTL cache of presigned file access URLs (matching S3 signed URL expiration). If a URL was accessed recently, it is served instantly with 0 network latency.
- **JSON-Only Hover/Touch Prefetching:** Non-blocking prefetching (`prefetchFileAccessUrl`) triggers on `onMouseEnter` and `onTouchStart` across file cards, table rows, and action menus. It queries only the lightweight JSON access endpoint (`/api/files/:id/access`) in advance, pre-populating the cache without downloading heavy media bytes until the user actually opens the item.
- **Instant Video Poster Frames & Async Image Decoding:** Lightbox video components (`PreviewVideo` in `PhotosView.jsx`) receive `posterUrl` / `poster` alongside `playsInline` to display immediate poster snapshots while video ranges buffer, avoiding blank playback areas. Thumbnail and preview `<img>` tags specify `loading="lazy"` and `decoding="async"` for optimal off-thread bitmap decoding.

### 2.10 Folder Upload 50-Character Validation & User Error Feedback
- **Client-Side Segment Pre-Validation:** `createFolderHierarchy` in `client/src/utils/folderUpload.js` extracts unique folder paths and validates each segment against the 50-character limit before issuing any network requests. If any directory segment exceeds 50 characters, it throws an immediate descriptive error (`Folder name "..." exceeds the 50-character limit. Please rename it and try again.`).
- **Clean Backend Error Propagation:** `POST /api/folders/ensure-tree` only falls back to the sequential legacy loop on HTTP 404. For all other error responses (400, 401, 403, 500), it extracts `err.response?.data?.error || err.message` and surfaces the clean message directly.
- **Backend 400 Validation Mapping:** `POST /api/folders/ensure-tree` in `server/routes/folders.js` enforces the 50-character segment limit and catches Mongoose `ValidationError` to return HTTP 400 (`{ error: 'Folder name cannot exceed 50 characters' }`) instead of 500.
- **Human-Readable Toasts:** `processFolderUpload` in `client/src/App.jsx` extracts `err?.response?.data?.error || err?.message || 'Failed to upload folder'` in its catch block and passes it to `toast.error(errorMsg)`, eliminating raw Axios status errors (`Request failed with status code 400`).

### 3.3. HttpOnly Session Authentication & Origin CSRF Guard
- **HttpOnly Session Cookie (`cg_auth_token`):** On authentication (`/login`, `/google`, `/verify-activation-otp`, `/verify-otp`, `/2fa/verify-login`), `attachAuthCookie` issues a 7-day JWT cookie configured with `{ httpOnly: true, secure: true, sameSite: 'none', domain: '.cloudguard.site', path: '/' }` in production (`SameSite=Lax` in local development).
- **Multi-Tier Token Extraction & Fallback:** Server authentication middleware (`authMiddleware`) prioritizes `req.cookies?.cg_auth_token`, falls back to direct raw cookie header parsing (`req.headers.cookie`), and supports valid `Authorization: Bearer <token>` while explicitly filtering out invalid literal values (`Bearer null`, `Bearer undefined`, `Bearer cookie-session`). Session version checks strictly normalize `Number(decoded.tokenVersion ?? 0)` against `Number(dbUser.tokenVersion ?? 0)` across all login flows (including 2FA `/api/auth/2fa/verify-login`), logging detailed `[Auth 401]` reasons to stderr on rejections.
- **Origin CSRF Protection:** State-changing HTTP verbs (`POST`, `PUT`, `PATCH`, `DELETE`) verified via lightweight middleware. For requests authenticated via cookie without an explicit `Bearer` header, the incoming `Origin` (or `Referer` origin) must match `ALLOWED_ORIGINS` (`http://localhost:5173`, `https://cloud-guard-self.vercel.app`, `https://cloudguard-app.duckdns.org`, `https://cloudguard.site`, `https://www.cloudguard.site`), otherwise returning `403 Forbidden`. Machine-to-machine webhooks (`/api/payments/webhook`) are exempted.
- **Client Session Flag & Loop Elimination:** Frontend sets `localStorage.setItem('cg_session_active', '1')`, validating session status against `GET /api/auth/me` on mount. Axios defaults, request interceptors, and a global `window.fetch` wrapper guarantee `config.withCredentials = true` and `credentials: 'include'` on all cross-subdomain API and asset requests (`https://cloudguard.site` -> `https://api.cloudguard.site` / `https://files.cloudguard.site`) while stripping invalid headers (`Bearer null`, `Bearer cookie-session`). Production cookie detection in `server/utils/edgeAuth.js` (`isProdDomain`) reliably binds cookies to `domain: '.cloudguard.site'`. On 401 responses or navigation to `/login?expired=true`, local storage keys (`cg_session_active`, `token`, `user`) are purged immediately before redirecting, breaking any infinite `/dashboard` <-> `/login?expired=true` ping-pong loops. Post-auth transitions across 2FA (`handleVerify2FA`), activation OTP (`handleVerifyActivationOtp`), and login in `AuthPage.jsx` enforce full hard navigation (`window.location.href = dest`) to ensure a clean remount with newly issued HttpOnly session cookies. Logout and account deletion clear both `cg_auth_token` and `cg_vault_session` cookies and increment `tokenVersion` in MongoDB to invalidate existing sessions across all devices.

### 3.4. DPDP-Compliant Deletion Audit & Abuse Prevention (`DeletedAccountLog`)
- **Zero-PII Hashed Deletion Log:** When an account is permanently deleted (`DELETE /api/auth/account`), personal records, files, and folders are purged. To prevent repeat 14-day trial farming and refund cycling without storing plaintext PII, a salted HMAC-SHA256 digest of the normalized email (`hashDeletedEmail`) is recorded in `DeletedAccountLog` with `hadTrial: true`, `claimedRefund: boolean`, and `deletedAt`.
- **Trial Consumption on Re-Registration:** If an email associated with a deleted account re-registers via local signup or Google OAuth, account creation succeeds normally, but the free trial is marked as consumed (`trialAlreadyUsed: true`, `plan: 'free'`, `trialExpiresAt = new Date()`, `storageLimit = 0`, `subscription.status = 'expired'`), requiring a paid subscription to upload assets.
- **Refund Claim Persistence:** Prior refund claims (`claimedRefund: true`) carry over to block repeat 7-day annual refunds (`hasPriorRefund = true` in `/api/payments/subscription-status`).

### 3.5. Env-Gated Cloudflare Turnstile Bot Protection
- **Bot Mitigation on Public Auth Endpoints:** Public email/password authentication routes (`/api/auth/register`, `/api/auth/login`, `/api/auth/forgot-password`) verify incoming single-use `turnstileToken` strings to mitigate automated credential stuffing, mass-registration bots, and OTP flooding attacks.
- **Fail-Open Safe Rollout Guard:** When `TURNSTILE_SECRET_KEY` is unconfigured, server verification immediately returns `{ success: true, skipped: true }`. Local dev environments and pre-key stages remain fully operational without friction.
- **Edge Verification Deadline:** Verification calls to Cloudflare's `siteverify` endpoint enforce an aggressive 4000ms timeout (`AbortSignal.timeout(4000)`) preventing third-party latency from degrading auth response times.
- **OAuth & TOTP Exemption:** Google OAuth (`/api/auth/google`), logout (`/api/auth/logout`), 2FA challenge resolution (`/api/auth/2fa/verify-login`), and OTP resend requests (`POST /api/auth/resend-otp`) do not require Turnstile verification. In `AuthPage.jsx`, `handleResendOtp` calls dedicated rate-limited `/api/auth/resend-otp` with `{ withCredentials: true }`, ensuring resend requests succeed without requiring Turnstile tokens while on the OTP view (where the challenge widget is unmounted).
- **Non-Breaking Client Integration:** The active authentication view (`AuthPage.jsx`, mounted at `/login` in `App.jsx`; legacy duplicate `Auth.jsx` purged) inspects `VITE_TURNSTILE_SITE_KEY`. If present, it asynchronously injects the Turnstile explicit script, rendering the dark-theme widget in `login`, `signup`, and `forgot-password` views with automatic single-use token resets on errors. If empty, the widget is omitted and forms submit normally.

### 3.6. Founder Monitor Routing & Cloaked Admin Authorization (`requireAdmin`)
- **Dynamic Cross-Subdomain Routing:** The Founder Monitor page (`client/src/pages/AdminMonitor.jsx`) defines `API_BASE_URL` dynamically (`(import.meta.env.VITE_API_URL || (window.location.hostname.endsWith('cloudguard.site') ? 'https://api.cloudguard.site' : 'http://localhost:5000')).replace(/\/$/, '')`), targeting the backend API origin rather than relative frontend hosting paths that result in `404 Not Found`. All requests enforce `{ withCredentials: true }` and strip invalid placeholder Authorization headers.
- **Normalized Admin User Resolution & Cookie Auth:** Admin middleware (`server/middleware/requireAdmin.js`) safely extracts user identifiers across `req.user?.id || req.user?._id || req.user?.userId`. If `req.user` is absent, it seamlessly parses the `cg_auth_token` HttpOnly cookie, raw `Cookie` header, Bearer header, or query token. Verified tokens with `req.user?.email` matching `ADMIN_EMAILS` are authorized immediately without database queries, while remaining requests verify the MongoDB user record. All unauthenticated or unauthorized requests return cloaked `404 Not Found` responses.

### 3.7. Universal Image Format 320px WebP Thumbnails, HEIC Grid Fallback & B2 Backfill Engine
- **Universal Client Thumbnail Generator (`client/src/utils/thumbnailHelper.js`):** Matches both `file.type.startsWith('image/')` and `IMAGE_EXTENSIONS_REGEX` (`/\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|tiff?|ico)$/i`), defaulting to a crisp 320px WebP (`quality: 0.78`). `.heic`/`.heif` uploads decode off-thread via WASM (`heicDecoder.js` -> `heicWorker.js`) with `heic2any` fallback prior to 320px `<canvas>` export. Standard and vector/icon formats try `createImageBitmap(file, { imageOrientation: 'from-image' })` first and fall back to `<img>` via `URL.createObjectURL(file)`.
- **Un-Thumbnailed HEIC Grid Fallback (`PhotosView.jsx`, `FileGridCard.jsx`, `cardPreviewGenerator.js`):** Grid cards and `PhotosThumbnailTile` recognize all 11 image format families (`JPEG, PNG, WebP, GIF, BMP, SVG, AVIF, HEIC, HEIF, TIFF, ICO`) and never pass raw `.heic`/`.heif` URLs directly into `<img src>`. When `thumbnailUrl` is missing or triggers `onError`, `.heic`/`.heif` assets transparently decode via `heicDecoder.js` with in-memory `Map` caching (`heicGridThumbCache` / `previewCache`).
- **Backend Image Coverage (`server/routes/photos.js`, `server/routes/files.js`):** `GET /api/photos` and `POST /api/files/finalize-upload` recognize all image MIME types (`/^image\//i`) and extensions (`/\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|tiff?|ico)$/i`), inferring canonical `image/*` MIME types on finalization when browsers supply `application/octet-stream` and attaching signed CDN-aware `thumbnailUrl`s.
- **Node.js B2 Image Backfill Script (`server/scripts/backfillImageThumbnails.js`):** Loads `server/.env`, queries active non-trashed image `File` records missing `thumbnailKey`, downloads objects from Backblaze B2, produces auto-oriented 320px WebP buffers (`quality: 78`) via `sharp` (automatically falling back to `heic-convert` for `.heic`/`.heif` when native libvips HEVC codecs are unavailable), uploads to `thumbnails/{userId}/{timestamp}-{fileId}.webp`, and saves `thumbnailKey` to MongoDB. (`ai-service/backfill_heic_thumbnails.py` remains available for Python-based HEIC backfills.)

### 3.8. Same-Origin `pdfjs-dist` Worker Bundling, In-Memory `ArrayBuffer` Decoding & Persistent Data URL Cache (`pdfThumbnailCache`)
- **Same-Origin Asset URL Worker Import:** To prevent 404s and SPA routing intercept bugs on PDF.js worker files, `client/src/utils/cardPreviewGenerator.js` uses Vite's `?url` asset import (`import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'`) and assigns `pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl`. This compiles the worker into a same-origin hashed asset (`dist/assets/pdf.worker.min-*.mjs`) without third-party CDN reliance.
- **Bypassing B2 Range 403 via `ArrayBuffer` Fetch:** When `pdfjsLib.getDocument({ url: accessUrl })` is supplied with an external URL, PDF.js issues HTTP `Range` requests (`Range: bytes=...`). Backblaze B2 presigned S3 URLs reject unsigned Range requests with HTTP `403 Forbidden`. To eliminate network range issues completely, `generatePdfThumbnail(fileId, accessUrl)` fetches the complete asset via standard `fetch(accessUrl)`, verifies `response.ok`, extracts `await response.arrayBuffer()`, and passes `{ data: new Uint8Array(arrayBuffer) }` to `pdfjsLib.getDocument(...)`. This ensures reliable in-memory decoding with zero Range requests.
- **15 MB File Size Threshold:** To avoid excessive memory allocation and bandwidth consumption on large PDF publications, `getCardPreview` checks `fileSize > 15 * 1024 * 1024` (15 MB) and returns `{ type: 'none' }` early, allowing large documents to display the styled static red PDF icon fallback smoothly.
- **Off-Screen WebP Canvas Extraction & Persistent Cache:** Page 1 renders onto an off-screen `<canvas>` at scale `~0.6–0.8` with a solid white background, converts to Base64 `image/webp` (with `image/png` fallback), and stores in module-level `pdfThumbnailCache` Map.
- **Zero-Flicker Grid Mounting:** `FileGridCard.jsx` reads `pdfThumbnailCache` synchronously on mount, eliminating re-fetching or re-parsing when switching folders or changing views. The styled red PDF icon sheet card serves strictly as a fallback for corrupt, password-protected, or oversized (>15 MB) documents.

### 3.9. Pricing Page HttpOnly Cookie Session Hydration & Cashfree Checkout Modal
- **Dynamic API Resolution & Credentialed Client:** `Pricing.jsx` resolves `API_BASE_URL` dynamically (`(import.meta.env.VITE_API_URL || (window.location.hostname.endsWith('cloudguard.site') ? 'https://api.cloudguard.site' : 'http://localhost:5000')).replace(/\/$/, '')`) and configures Axios with `withCredentials: true`, systematically removing invalid Bearer token placeholders (`Bearer null`, `Bearer cookie-session`).
- **On-Mount HttpOnly Session Hydration:** Eliminates reliance on `localStorage.getItem('token')`. On component mount, `hydrateSession` calls `GET /api/auth/me` with `{ withCredentials: true }`, populating `user` in state and local storage, triggering `refreshUser()` to sync active subscription status (`/api/payments/subscription-status`), and dispatching `cloudguard:auth-changed`.
- **Direct Plan Selection & Order Summary Modal:** For authenticated users, clicking any plan tier calculates upgrade/downgrade deltas via `POST /api/payments/preview-transition` and sets `orderSummaryPlan` to open the Order Summary modal directly, bypassing any `/login` redirection. Unauthenticated clicks stash target plan details in `sessionStorage` and route to `/login?mode=signup&redirect=...`.
- **Dynamic Cashfree SDK Injection & Modal Checkout:** In `executeCheckout`, the Cashfree v3 SDK (`https://sdk.cashfree.com/js/v3/cashfree.js`) is loaded on demand if absent from `window.Cashfree`. Mode resolves to `'production'` on `cloudguard.site` domains and `'sandbox'` locally. The Cashfree checkout overlay opens via `cashfree.checkout({ paymentSessionId, redirectTarget: '_modal' })`, with verification via `GET /api/payments/verify/:orderId`. Scheduled downgrades display confirmation toasts and dismiss without page bounces.
- **Authenticated Login Redirect Preservation (`client/src/App.jsx`):** Added `AuthenticatedLoginRedirect` to authenticated `<Routes>` for `/login`, `/register`, and `/signup`. When an authenticated user arrives at `/login?redirect=/pricing...`, internal relative paths (beginning with `/` and not `//`) are preserved with plan and billing cycle parameters rather than bouncing unconditionally to `/dashboard`.

### 3.10. Profile Settings HttpOnly Cookie Auth, Plan State & Invoice Links
- **Dynamic API Resolution & Credentialed Client:** `ProfileSettings.jsx` resolves `API_BASE_URL` dynamically (`(import.meta.env.VITE_API_URL || (window.location.hostname.endsWith('cloudguard.site') ? 'https://api.cloudguard.site' : 'http://localhost:5000')).replace(/\/$/, '')`) and configures Axios with `withCredentials: true`, systematically removing invalid Bearer token placeholders (`Bearer null`, `Bearer cookie-session`).
- **Subscription Lifecycle & Event Synchronization:** `fetchSubscriptionData` retrieves `GET /api/payments/subscription-status` and `GET /api/payments/history` on initial mount and whenever `cloudguard:subscription-updated` fires, ensuring state stays in sync following checkouts, cancellations, or renewals.
- **Canonical Tier Name & Action Alignment:** Paid tiers (`tier_50gb`, `tier_100gb`, `tier_200gb`) display canonical names (`Essential Vault (50 GB)`, `Pro Vault (100 GB)`, `Ultra Vault (200 GB)`), billing cycle, and expiry or renewal timelines across active, cancelled, and past-due states. Action buttons cleanly surface **Change Plan** and **Cancel Subscription** (or **Resume Subscription**) instead of misrepresenting paid plans as `Free Trial (5 GB)`.
- **Direct Invoice Links:** Official receipts in the Billing History table point directly to `${API_BASE_URL}/api/payments/invoice/${item.orderId}` with `target="_blank" rel="noopener noreferrer"`.
- **Secure Profile Operations:** All profile mutations (`/auth/profile`, `/auth/2fa/*`, `/payments/reactivate-subscription`, `/payments/cancel-subscription`, `/payments/cancel-scheduled-downgrade`, `/auth/account`, `/auth/password`) operate via the credentialed Axios client without raw storage tokens.

### 3.11. Full-Client HttpOnly Cookie Auth & Production API_BASE_URL Alignment
- **Zero-Failure API Resolution (`config.js`):** Updated fallback logic in `client/src/config.js` so `API_BASE_URL` deterministically evaluates to `https://api.cloudguard.site` whenever `window.location.hostname` ends with `cloudguard.site` or `import.meta.env.PROD` is true. This prevents empty string fallbacks from causing relative `/api/...` calls to 404 against Cloudflare Pages static hosting.
- **Client-Wide HttpOnly Cookie Credentials:** Ensured all remaining client modules making backend API calls (`Dashboard.jsx`, `PhotosView.jsx`, `UploadContext.jsx`, `downloadHelper.js`, `BinView.jsx`, `StorageQuotaBanner.jsx`, `SubscriptionAlertBanner.jsx`, `FolderDetailsModal.jsx`, `MoveModal.jsx`, `MediaCarouselModal.jsx`, `Settings.jsx`, `api.js`, `accessUrlCache.js`, `folderUpload.js`, `cardPreviewGenerator.js`) specify `{ withCredentials: true }` (or `credentials: 'include'`).
- **Authorization Header Hygiene:** Completely eliminated placeholder transmissions (`Bearer null`, `Bearer undefined`, `Bearer cookie-session`) across all components, guaranteeing backend authentication routes strictly evaluate the `cg_auth_token` HttpOnly session cookie without spurious 401 rejections.
- **Session-Aware Polling:** Restored live telemetry updates in `StorageQuotaBanner.jsx`, `SubscriptionAlertBanner.jsx`, and `cardPreviewGenerator.js` by checking active session state (`cg_session_active === '1'`) instead of aborting early due to absent `localStorage` tokens.

### 3.12. Tenant-Isolated Sharing ("Shared with me") & Compact Admin-Gated Sidebar
- **Compact Zero-Scroll Sidebar & Strict Admin Guard:** Tightened sidebar navigation density (`py-3`, `py-1.5 px-3`, `min-h-[36px]`, `space-y-0.5`, `w-4 h-4` icons) in `client/src/App.jsx`, added the **Shared with me** tab below **Photos**, and guarded **Monitor** strictly with `{isAdmin === true && (...)}` (`GET /api/admin/me` checking `ADMIN_EMAILS`).
- **Share Data Model (`server/models/Share.js`):** Stores `ownerId`, `recipientId`, `recipientEmail`, `itemType` (`'file' | 'folder'`), `itemId`, and `permission: 'viewer'` with a unique index on `{ ownerId, recipientId, itemType, itemId }`.
- **Tenant-Isolated `/api/shares` Router (`server/routes/shares.js`) & Shared Access Fallback (`server/routes/files.js`):**
  - `POST /api/shares` (accepting `{ itemType, itemId, recipientEmail }` as well as `{ folderId, fileId, email }` aliases) & `GET /api/shares/item/:itemType/:itemId`: Verify caller ownership (`buildTenantQuery`), disallow self-sharing (`400`) and duplicates (`409`), and manage viewer grants.
  - `GET /api/shares/by-me`: Returns active, non-trashed outbound shares owned by the user (`items` grouped by `${itemType}:${itemId}` with `recipients` array and `sharedItemIds`) for inline **My Files** badges and the **Shared by me** manager.
  - `DELETE /api/shares/:shareId`: Permits removal strictly by `ownerId` or `recipientId` (`403` otherwise).
  - `GET /api/shares/with-me`, `GET /api/shares/folder/:folderId/contents`, `GET /api/shares/folder/:folderId/download-manifest`, `GET /api/shares/file/:fileId/access`, & shared recipient fallback in `GET /api/files/:id/access`: Validate active non-trashed shares (walking ancestor `parentId`/`parentFolder` with cycle protection and checking `isTrash: { $ne: true }` at every level) and issue direct Backblaze B2 presigned `GetObjectCommand` URLs (`AWS_ENDPOINT`, 3600s for thumbnails in subfolder contents and `/by-me`, 300s for access/manifests, 60s for download) without rewriting to `CDN_DOWNLOAD_URL`, keeping `cg_vault_session` single-tenant path isolation intact and preventing SigV4 `SignatureDoesNotMatch` on `/api/files/:id/download-url` / sequential (`> 300 MB`) downloads.
- **Orphaned Share Cleanup:** Permanent file and folder purges in `server/routes/files.js` run `Share.deleteMany` to prevent stale share entries.
- **Frontend Share Modal, Folder/Batch ZIP Tray Downloads, Grid/List Views & Portal Action Menus:** `client/src/components/ShareModal.jsx`, `client/src/components/FileGridCard.jsx`, `client/src/utils/downloadHelper.js`, `client/src/context/DownloadContext.jsx`, and `client/src/App.jsx` provide **Share** `⋮` actions on individual files and folders in both Grid (`FileGridCard.jsx`) and List views, recursive folder & multi-item ZIP downloads (with nested `archivePath` packing via `JSZip` or >300 MB sequential fallback) tracked inside `DownloadContext.runTrackedDownload` (auto-opening the **DOWNLOADS** tray with threshold-aware naming), owner invite/revoke controls, inline `Users` shared indicators on **My Files** cards/rows, a conditional **Shared with me | Shared by me (N)** segmented toggle with clickable file previews, recipient removal, and `+ Share`, a persisted **Grid / List** toggle (`cloudguard_shared_view`), emerald-500 multi-select checkboxes and floating action bars, a viewport-clamped `createPortal` Shared `⋮` dropdown (`z-[9999]`), and a read-only **Shared with me** browser with all upload, rename, move, and delete controls hidden.
- **Ephemeral In-App Share Notifications & Localhost Cookie Alignment:** `server/models/Notification.js` (7-day TTL index), `server/routes/notifications.js`, `server/routes/shares.js` (non-blocking create on `POST /api/shares`, zero email), and `client/src/context/NotificationContext.jsx` deliver unread-only share alerts (`DesktopHeaderNotificationButton` hidden when `unreadCount === 0`, mobile-only `sm:hidden` User Avatar inbox & badge, sidebar count pill, one-time toast + `cloudguard:shares-updated` auto-refresh, and mutual tray dismissal via `cloudguard:user-menu-opened`). `App.jsx`, `SubscriptionAlertBanner.jsx`, `server/routes/payments.js`, and `server/utils/edgeAuth.js` (`isLocalhostRequest`) guard background notification/payment 401 redirects and ensure host-only `secure: false; sameSite: 'lax'` cookies on `localhost` while keeping `.cloudguard.site` production cookie settings intact.

### 3.13. Client-Side `.zip` Archive Explorer & Zero-RAM Proxy Fallback
- **In-Browser Hierarchical `JSZip` Explorer (`client/src/components/ZipArchivePreview.jsx` & `DownloadContext.jsx`):** Normalizes explicit and implicit directory structures into folder-by-folder navigation (`currentPath`, back/up arrow, clickable breadcrumbs, search across full paths with relative parent labels), supports inline previews for text/code/image/PDF entries (with device-aware auto-preview caps and memory cleanup), and renames single-file actions to **`Download`**, calling `DownloadContext.recordBlobDownload({ name, size })` so extracted files appear immediately in `HeaderDownloadButton` with its green `✓` badge and history tray.
- **Zip-Bomb & Structural Defenses:** Enforces hard pre-render limits (`1,000` maximum archive entries, `500 MB` cumulative declared uncompressed size), disables nested inline `.zip` previewing, and verifies both declared (`_data.uncompressedSize`) and post-decompression (`blob.size`) bytes against a `100 MB` per-entry limit.
- **Timing, Magic-Byte & CORS Fallback (`GET /api/files/:id/stream-zip`):** `ZipArchivePreview` waits cleanly while `fileUrl` resolves, verifies HTTP OK + `PK` (`0x50 0x4B`) magic bytes, classifies encrypted archive errors accurately, and automatically falls back on CORS/network rejections to `GET /api/files/:id/stream-zip` (`server/routes/files.js`). `stream-zip` reuses `resolveAccessibleFileForUser` (enforcing ownership/share access and recipient subscription gating), caps proxied inline previews at `50 MB` (`MAX_ZIP_PROXY_BYTES`), and pipes `GetObjectCommand` directly to `res` with zero server disk or RAM buffering.

### 3.14. Shared-with-Me Vault Gating, Account Lifecycle & Drag-and-Drop Reliability
- **Active-Vault Share Gating (`server/routes/shares.js`, `server/routes/files.js`, `client/src/App.jsx`):** Added `checkRecipientShareAccess` across `GET /api/shares/with-me`, `/folder/:folderId/contents`, `/file/:fileId/access`, `/folder/:folderId/download-manifest` (for non-owners), and `GET /api/files/:id/access` recipient fallback, blocking `past_due` and expired trial/paid accounts with `403` while preserving active beta accounts (`plan === 'free'`, `subscription.status === 'active'`, `trialExpiresAt === null`). `App.jsx` renders a locked upgrade CTA inside **Shared with me** on `403`.
- **Non-Hanging Account Deletion & Banner/Pricing Truthfulness (`server/routes/auth.js`, `ProfileSettings.jsx`, `TrialBanner.jsx`, `Pricing.jsx`):** Bounded S3/database purge cleanup in `DELETE /api/auth/account` so the response completes reliably and resets the client session cleanly, hid `TrialBanner` when `trialAlreadyUsed` or trial/subscription expiration applies, and updated the `/pricing` 14-Day Trial card CTA to display **`Trial Already Used`** or **`Trial Ended`** as appropriate.
- **Synchronous Drag-and-Drop Capture (`client/src/utils/folderUpload.js`, `client/src/App.jsx`):** Captured `e.dataTransfer.files` and `webkitGetAsEntry()` handles synchronously at the start of `onDrop` before async awaits, with `dataTransfer.files` fallback for single/multi-file explorer drops.

### 3.15. Smart Duplicate & Large-File Cleaner
- **Two-Pass Hash + Name/Size Duplicate Aggregation (`GET /api/files/cleaner`, `File.sha256`, `cryptoHelper.js`):** `client/src/utils/cryptoHelper.js` computes device-aware SHA-256 digests (`50 MB` full-hash cap on mobile/low-RAM `deviceMemory <= 4`, `250 MB` full-hash cap on desktop, falling back to a `10 MB` header slice for larger files without returning `null` due to file size), awaited cleanly by `UploadContext.jsx` for both single-PUT and multipart uploads. `POST /api/files/finalize-upload` (`server/routes/files.js`) validates and persists normalized `sha256` before any early return (`clean` idempotency backfill, whitelist Gate 0, `>512 MB`, or AI-timeout `unverified`). `GET /api/files/cleaner` (`server/routes/files.js`, above `/:id` routes) scans active `'clean'` and `'unverified'` files, performs Pass 1 grouping by composite `${sha256}::${size}` (`>= 2` copies, matching renamed copies while avoiding >50 MB/250 MB slice collisions across sizes) and Pass 2 fallback grouping by `{ normalizedName, size }` (catching unhashed/mixed-hash legacy files), sorts groups by `reclaimableBytes` descending and copies oldest-first, retrieves top 15 largest files, and resolves folder breadcrumb paths (`folderName`, `folderPath`).
- **Safe Move-to-Bin Cleaner UI (`client/src/components/StorageCleanerModal.jsx` & `App.jsx`):** Launched from `Clean Up Storage` triggers in the sidebar and storage card in `App.jsx`, rendering **Exact Duplicates** (oldest copy labeled `Original (Keep)` and unchecked; newer duplicates pre-selected with `emerald-500` checkboxes) and **Largest Files** tabs without auto-refresh polling (`isOpen` transition fetch only). All cleanup actions route safely through `POST /api/files/delete-batch` (`isTrash: true`).

### 3.16. Public Expiring Share Links & Encrypted Request Files (Drops)
- **Public Expiring Share Links (`ShareLink.js`, `shares.js`, `ShareModal.jsx`, `PublicShareView.jsx`):** Users can create expiring public links (`/s/:token`, `24h` / `7d` / `30d` TTL with MongoDB auto-purge, optional PIN with IP-rate-limited unlock, `Allow Download` vs `View-Only`, single file or root folder). Public resolution masks protected names until PIN unlock, strips `pending_scan` / `threat_purged` files and `unverified` risky executables, supports `>300 MB` sequential folder downloads and instant download cancellation, and routes media via zero-egress `files.cloudguard.site` / B2 presigned URLs.
- **Encrypted Request Files (`DropRequest.js`, `drops.js`, `RequestFilesModal.jsx`, `PublicDropView.jsx`):** Active users can create expiring, optionally PIN-protected drop links (`/drop/:token`) into a chosen vault folder with optional file count caps. External senders upload directly to B2 (`500 MB` cap), followed by `HeadObjectCommand` actual-byte verification, malware/EICAR/AI heuristic inspection, fail-secure `unverified` classification for timed-out risky executables, atomic `User.storageUsed <= storageLimit` reservation, and atomic `DropRequest` `maxFiles` slot reservation with S3/DB rollback on exhaustion.

### 3.17. Pre-Merge Security & Upload Resilience Hardening
- **Upload & Quota Integrity (`files.js`, `UploadContext.jsx`):** `POST /api/files/finalize-upload` uses atomic `User.findOneAndUpdate` quota checks (`reserveUserStorageQuota`) with S3/DB rollback, transient exponential backoff retries on burst uploads, and fail-secure `'unverified'` marking on AI scan timeouts for risky executable extensions. `POST /multipart/sign-part` and `POST /multipart/complete` enforce `buildTenantQuery`, `file.s3Key === s3Key`, and `securityStatus === 'pending_scan'`.
- **Cross-Tenant, Input & Payment Hardening (`files.js`, `folders.js`, `payments.js`, `auth.js`, `ProfileSettings.jsx`):** Strict `ObjectId.isValid` checks (`400`) across `folders.js` and `files.js`; `pending_scan`/malicious download guards on `/download` & `/download-url`; `buildTenantQuery` across `handleBinRestore` step 3, `handleFileMove`, `handleFileRename`, and `handleFolderRenameInFiles`; authenticated tenant-owned `GET /api/payments/invoices/:id/download` and `/invoice/:orderId` returning zero-dependency A4 PDF 1.4 binaries (`buildInvoicePdfBuffer` with `wrapPdfLines(..., 36)` and single-pass `escapePdfText`) paired with direct `<a href download>` links in `ProfileSettings.jsx`; strict Cashfree webhook HMAC-SHA256 `crypto.timingSafeEqual` enforcement (`401` on missing/invalid signature); and explicit `{ algorithms: ['HS256'] }` on 2FA `jwt.verify` (`POST /api/auth/2fa/verify-login`).

### 3.18. Sidebar Polish, `/security` Trust Page & Mobile Landing Header
- **Sidebar `Tools` Pill Alignment (`client/src/App.jsx`):** Grouped **Clean Up Storage** and **Request Files** under a collapsible `Tools` label using the exact `h-10 px-3.5 rounded-full` pill styling of the upper sidebar tabs (`Recent`, `Bin`) while preserving `SidebarUpgradeCard` (**Vault Plan**) in its original position and styling.
- **`/security` Page & Universal Footer (`SecurityTrust.jsx`, `RouteSeo.jsx`, `Footer.jsx`, `App.jsx`):** Added the public `/security` (**Security & Trust at CloudGuard**) route detailing TLS 1.3 in transit, AES-256 server-side encryption at rest, AI threat protection, 2FA/sharing controls, and DPDP Act, 2023 compliance (using plain `delete`/`deleted` copy), registered public SEO metadata in `RouteSeo.jsx`, and linked **Security & Trust** in `Footer.jsx`.
- **Mobile Landing Header (`client/src/pages/LandingPage.jsx`):** Adjusted `<nav>` spacing (`px-4 sm:px-6 lg:px-8`) and grouped **Pricing** and **LOGIN** in a right-aligned `ml-auto flex items-center gap-3 sm:gap-5 shrink-0` cluster with `whitespace-nowrap` to prevent overlap on 375px–393px screens.

### 3.19. Immediate File Rename UI Sync & Cache Eviction
- **In-Place File Rename Sync (`client/src/App.jsx`, `client/src/utils/accessUrlCache.js`, `server/routes/files.js`):** `handleFileRename` returns `{ success: true, file, name: file.name }`. On `200 OK`, `handleRenameFileSubmit` (`App.jsx`) updates `files`, `fileDetailsTarget`, and `previewFile` synchronously in-place, guards duplicate submissions via `isRenamingFile` with modal spinner state (`Renaming...`), evicts both local `accessUrlCache` and shared `accessCache` / `inFlightPrefetches` via `evictCachedAccessUrl(targetId)`, displays the `"File renamed"` toast, and dispatches `cloudguard:files-updated`.

### 3.20. Smart TV & Chromium 87+ Browser Compatibility (No Legacy Bundle Overhead)
- **Single-ESM Transpilation & `Promise.withResolvers` Guard (`client/vite.config.js`, `client/index.html`):** Set `build.target` to `['chrome87', 'edge88', 'firefox78', 'safari14']` for 2022–2026 Smart TV and older Chromium compatibility without `@vitejs/plugin-legacy`, paired with an inline ES5 `<head>` guard defining `Promise.withResolvers` when unavailable (preventing Chromium 108–118 PDF.js crashes).
- **Lazy `pdfjs-dist` Chunking & Root ErrorBoundary (`client/src/components/ZipArchivePreview.jsx`, `client/src/main.jsx`):** Converted `ZipPdfCanvasViewer` to dynamic `await import('pdfjs-dist')` with `GlobalWorkerOptions.workerSrc` setup so `pdfjs-dist` stays isolated from the boot chunk, and wrapped `<App />` in a lightweight root `ErrorBoundary` displaying a dark-mode fallback card (`"Unable to render on this browser"`) with a direct link to `https://cloudguard.site`.

### 3.21. Active Device Sessions & Remote Logout (`feature/active-sessions`)
- **Device Session Tracking (`server/models/User.js`, `server/utils/sessionHelper.js`, `server/middleware/auth.js`, `server/routes/auth.js`):** Added `sessions` subdocuments to `User` (`sessionId`, `deviceLabel`, `deviceType`, `browser`, `os`, `ipAddress`, `createdAt`, `lastActiveAt`) populated atomically via `createAndPruneSession` (Cloudflare `cf-connecting-ip` priority, allow-listed UA parsing with `CloudGuardApp` Android/iOS session detection, 15-session `$slice` cap) with `sid` embedded on all 7-day JWT issuances, enforced strictly inside `authMiddleware` alongside non-blocking 5-minute `lastActiveAt` updates.
- **Single-Device Logout, Revocation & Settings UI (`server/routes/auth.js`, `client/src/components/ProfileSettings.jsx`):** Scoped `POST /api/auth/logout` to pull only the verified `sid` (incrementing `tokenVersion` on legacy tokens), updated forgot-password resets to clear `sessions: []` and authenticated password updates (`PUT /password`, `POST /change-password`) to rotate `tokenVersion` + replace `sessions` with the current device, added `GET /api/auth/sessions`, `POST /api/auth/sessions/revoke-others`, and `DELETE /api/auth/sessions/:sessionId`, and rendered the **Active Sessions & Devices** card in `ProfileSettings.jsx` with silent tab-focus/visibility/15s polling (2s deduplication cooldown), `401` login redirect, token sync, and `revokingOthersLockRef` double-click protection.

### 3.22. Fail-Fast 500 MB Archive Preview Guard
- **Oversized `.zip` Guard (`server/routes/files.js`, `client/src/components/ZipArchivePreview.jsx`):** Updated `GET /api/files/:id/stream-zip` (`MAX_ZIP_PROXY_BYTES = 500 MB`) to fail fast with HTTP `413` (`Archive exceeds 500 MB preview limit. Please download to view.`) before opening any Backblaze B2 S3 stream, and updated `ZipArchivePreview.jsx` so archives over `500 MB` bypass `fetch(fileUrl)`/`/stream-zip` and **Load Archive Contents**, immediately rendering the formatted size notice alongside **Download .ZIP**.

### 3.23. Capacitor Android App Initialization (`feature/android-app`)
- **Capacitor Project & Native CORS Origins (`server/server.js`, `client/capacitor.config.json`, `client/android/`):** Appended `'https://localhost'`, `'http://localhost'`, and `'capacitor://localhost'` to `ALLOWED_ORIGINS` (`server/server.js`) without altering web origins or `HttpOnly` cookie behavior, installed `@capacitor/core`, `@capacitor/cli`, and `@capacitor/android` (`client/package.json`), configured `client/capacitor.config.json` (`appId: "site.cloudguard.app"`, `androidScheme: "https"`), and generated the native Android project (`client/android/`).
- **Native-Only API Base URL & Bearer Token Persistence (`client/src/main.jsx`, `client/src/App.jsx`, `client/src/pages/AuthPage.jsx`):** Gated behind `Capacitor.isNativePlatform()`, configured `axios.defaults.baseURL`, relative `/api/` `window.fetch` prefixing, `Authorization: Bearer <token>` injection, and real JWT persistence in `localStorage` across Google login, Google consent signup, activation OTP, OTP verification, 2FA verify-login, and email login while keeping web `HttpOnly` `'cookie-session'` behavior intact.

---

## 4. Changelog & Architectural Milestones

| Commit | Date | Milestone Description |
| :--- | :--- | :--- |
| `HEAD` | 2026-12-14 | **Native APK Session Detection (`CloudGuardApp`):** Updated `parseClientDevice` in `server/utils/sessionHelper.js` to classify `CloudGuardApp` User-Agents as `CloudGuard App on Android` / `CloudGuard App on iOS` (`browser: 'CloudGuard App'`, `deviceType: 'mobile'`). |
| `HEAD` | 2026-12-03 | **Capacitor Android App Initialization:** Appended Android WebView origins to `ALLOWED_ORIGINS` (`server/server.js`), installed Capacitor packages and scaffolded `client/android/` + `client/capacitor.config.json`, and gated native `axios.defaults.baseURL`, `/api/` `fetch` routing, and real JWT Bearer persistence behind `Capacitor.isNativePlatform()` (`main.jsx`, `App.jsx`, `AuthPage.jsx`). |
| `a440aa2` | 2026-12-03 | **Fail-Fast 500 MB Archive Preview Guard:** Raised `MAX_ZIP_PROXY_BYTES` in `GET /api/files/:id/stream-zip` (`server/routes/files.js`) with early HTTP `413` rejection prior to S3 streaming and short-circuited `ZipArchivePreview.jsx` (>500 MB) to hide **Load Archive Contents** and render formatted size notice + **Download .ZIP**. |
| `e26fd4f` | 2026-12-03 | **Active Device Sessions & Remote Logout:** Added `User.sessions`, sanitized `sessionHelper.js` (`createAndPruneSession` / `parseClientDevice`), mandatory `sid` enforcement in `auth.js` middleware, single-device `/logout`, password/reset session revocation, `GET/POST/DELETE /api/auth/sessions*` routes, and the **Active Sessions & Devices** UI card with silent focus/visibility sync and double-click lock in `ProfileSettings.jsx`. |
| `92bb3fb` | 2026-12-03 | **Smart TV & Chromium 87+ Compatibility:** Configured Vite `build.target` (`chrome87`, `edge88`, `firefox78`, `safari14`) in `vite.config.js`, added `Promise.withResolvers` inline guard in `index.html`, converted `ZipArchivePreview.jsx` to lazy `await import('pdfjs-dist')`, and wrapped `<App />` in a root `ErrorBoundary` in `main.jsx`. |
| `699702e` | 2026-12-03 | **Immediate UI State Update on File Rename:** Aligned `handleFileRename` (`server/routes/files.js`) to return `{ success: true, file, name: file.name }`, added `evictCachedAccessUrl` (`client/src/utils/accessUrlCache.js`), added `isRenamingFile` modal guard/spinner + synchronous in-place updates for `files`, `fileDetailsTarget`, and `previewFile` with `cloudguard:files-updated` dispatch (`client/src/App.jsx`). |
| `HEAD` | 2026-12-02 | **Direct PDF Invoices, Sidebar `Tools` Alignment, `/security` Page & Mobile Header Polish:** Replaced `pdfkit` streaming with zero-dependency wrapped A4 PDF 1.4 `buildInvoicePdfBuffer` (`payments.js`) + direct `<a download>` links (`ProfileSettings.jsx`), aligned sidebar **Tools** pills with upper tabs (`App.jsx`), launched `/security` (`SecurityTrust.jsx`, `RouteSeo.jsx`, `Footer.jsx`, `App.jsx`), and tightened mobile `<nav>` spacing (`LandingPage.jsx`). |
| `ea6cd47` | 2026-12-02 | **Device-Aware SHA-256 Hashing & `sha256::size` Cleaner Keying:** Updated `cryptoHelper.js` (`50 MB` constrained / `250 MB` desktop full-file threshold with `10 MB` slice fallback) and `UploadContext.jsx` (removed 500ms race truncation), persisted normalized `sha256` prior to early returns in `POST /api/files/finalize-upload`, and keyed `GET /api/files/cleaner` Pass 1 on `${sha256}::${size}` (`files.js`). |
| `5b2b437` | 2026-12-02 | **Pre-Merge Security Hardening (Phases 1 & 2):** Hardened multipart S3 ownership (`files.js`), atomic `User` quota + `DropRequest` `maxFiles` reservations with S3/DB rollback (`files.js`, `drops.js`), fail-secure `unverified` handling on AI timeouts (`files.js`, `drops.js`), public share `pending_scan`/executable gates (`shares.js`), strict `ObjectId` & `buildTenantQuery` scoping (`files.js`, `folders.js`), authenticated tenant-scoped invoice routes + Cashfree webhook HMAC `timingSafeEqual` enforcement (`payments.js`) with credentialed blob viewer (`ProfileSettings.jsx`), and `{ algorithms: ['HS256'] }` on 2FA JWT verification (`auth.js`). |
| `HEAD` | 2026-12-01 | **External Expiring Share Links, Encrypted Request Files & Upload Resilience:** Built public share links (`/s/:token` via `ShareLink.js`, `shares.js`, `PublicShareView.jsx`, `ShareModal.jsx`) with folder/sequential downloads and PIN rate-limiting; built Encrypted Request Files (`/drop/:token` via `DropRequest.js`, `drops.js`, `RequestFilesModal.jsx`, `PublicDropView.jsx`); hardened burst `finalize-upload` retries + Retry buttons (`UploadContext.jsx`, `files.js`); upgraded `/api/files/cleaner` to two-pass `sha256` + `name_size` grouping and stopped 15s auto-refresh polling in `StorageCleanerModal.jsx`. |
| `HEAD` | 2026-12-01 | **Smart Duplicate & Large-File Cleaner:** Added `sha256` persistence/index to `File.js` + `finalize-upload`, implemented `GET /api/files/cleaner` (`server/routes/files.js`) for exact `(sha256, size)` duplicate groups, top-15 largest files, and folder breadcrumb resolution, built `StorageCleanerModal.jsx` (`Exact Duplicates` & `Largest Files` tabs routing through `POST /api/files/delete-batch`), and wired `Clean Up Storage` triggers into `App.jsx`. |
| `HEAD` | 2026-11-29 | **Hierarchical `.zip` Navigation, Breadcrumbs & Header Download Tray Sync:** Upgraded `ZipArchivePreview.jsx` to synthesize implicit folders, browse folder-by-folder with clickable breadcrumbs, display relative parent paths during search, rename **`Extract`** to **`Download`**, and register in-memory extracted downloads via `DownloadContext.recordBlobDownload` (`HeaderDownloadButton` checkmark badge + tray history + toast). |
| `d0de9f2` | 2026-11-29 | **Interactive `.zip` Archive Viewer, CORS Stream Fallback, Share Gating & Drag-and-Drop Fixes:** Added `ZipArchivePreview.jsx` (client-side `JSZip` archive tree, inline previews/extraction, 1,000-entry / 500 MB / 100 MB zip-bomb guards, PK magic-byte check, and CORS/network fallback) paired with zero-RAM `GET /api/files/:id/stream-zip` (`server/routes/files.js`); gated incoming **Shared with me** access for `past_due`/expired recipients (`shares.js`, `files.js`, `App.jsx`); prevented `DELETE /api/auth/account` hangs (`auth.js`, `ProfileSettings.jsx`); hid contradictory `TrialBanner` and aligned `/pricing` trial CTA states (`Trial Already Used` / `Trial Ended`); and fixed synchronous `DataTransfer` capture for Windows File Explorer drag-and-drop (`App.jsx`, `folderUpload.js`). |
| `HEAD` | 2026-11-29 | **Zero-Clutter Share Notifications & Localhost Auth Cookie Fix:** Added `Notification` model (7-day TTL), `/api/notifications` router, non-blocking notification creation in `POST /api/shares` (no email), `NotificationContext.jsx` (unread-only `DesktopHeaderNotificationButton` hidden when `unreadCount === 0`, mobile-only `sm:hidden` avatar inbox/badge, sidebar pill, one-time toast, and mutual tray dismissal), background 401 redirect exemptions for `/api/notifications` and `/api/payments/` in `App.jsx`, `SubscriptionAlertBanner.jsx` auth guard, and `isLocalhostRequest` cookie handling in `server/utils/edgeAuth.js`. |
| `HEAD` | 2026-11-28 | **Folder ZIP Downloads, Download Tray Sync, Shared Grid/List Toggle & Portaled Menus:** Added `GET /api/shares/folder/:folderId/download-manifest` (`server/routes/shares.js`) and nested `archivePath` ZIP support (`downloadHelper.js`), wired folder & multi-item batch downloads in both **My Files** and **Shared** to `DownloadContext.runTrackedDownload` with auto-opening **DOWNLOADS** dropdown and threshold-aware naming (`<= 300 MB` `.zip` vs sequential file-count labels), fixed direct Backblaze B2 presigned URLs on `GET /api/files/:id/download-url` to prevent `SignatureDoesNotMatch`, added a persisted Grid/List view toggle (`cloudguard_shared_view`) to the Shared tab, and replaced static Shared `⋮` menus with a viewport-clamped `createPortal` menu (`App.jsx`). |
| `HEAD` | 2026-11-28 | **Shared Multi-Select & Individual File Sharing:** Added top-left emerald selection checkboxes and floating action bars across Shared tabs (`App.jsx`), exposed **Share** inside `FileGridCard.jsx` Grid View menus alongside List View for standalone files (`onShare` -> `ShareModal`), enabled clickable previews on **Shared by me** file rows, added legacy `{ folderId, fileId, email }` alias normalization in `POST /api/shares` (`server/routes/shares.js`), and enabled read-only direct B2 signed URL fallback for shared recipients in `GET /api/files/:id/access` (`server/routes/files.js`). |
| `HEAD` | 2026-11-25 | **Conditional Shared by me View, Inline Badges & Subfolder Thumbnails:** Added `GET /api/shares/by-me`, signed 1-hour direct B2 `thumbnailUrl`s inside `GET /api/shares/folder/:folderId/contents` and `/by-me`, rendered inline `Users` shared indicators across **My Files** cards/rows, and added the conditional **Shared with me | Shared by me** segmented toggle in `App.jsx` (hidden when `0` outbound shares). |
| `HEAD` | 2026-11-25 | **Tenant-Isolated Sharing ("Shared with me") & Compact Sidebar:** Built `ShareModal.jsx`, live read-only **Shared with me** folder/file viewer with breadcrumbs in `App.jsx`, compact zero-scroll sidebar with strict `isAdmin === true` **Monitor** gating, `server/models/Share.js`, `server/routes/shares.js` (direct B2 presigned URLs preserving `cg_vault_session` single-tenant isolation), and `Share` cleanup on permanent purge. |
| `HEAD` | 2026-11-24 | **Universal Image Format 320px WebP Thumbnails & Backfill Engine:** Extended `thumbnailHelper.js`, `cardPreviewGenerator.js`, `FileGridCard.jsx`, `PhotosView.jsx`, `server/routes/photos.js`, and `server/routes/files.js` to support all image formats (JPEG, PNG, WebP, GIF, BMP, SVG, AVIF, HEIC, HEIF, TIFF, ICO) with 320px WebP upload thumbnails (WASM `heicDecoder.js` for HEIC/HEIF, `createImageBitmap` + `URL.createObjectURL` fallback for SVG/ICO), safe HEIC grid decoding fallback with `Map` caching, and added `server/scripts/backfillImageThumbnails.js` (`sharp` + `heic-convert`) for Backblaze B2 backfill. |
| `HEAD` | 2026-11-24 | **Folder Upload 50-Char Validation & Toast Error Propagation:** Added client-side 50-character pre-check in `folderUpload.js`, restricted `/ensure-tree` fallback strictly to HTTP 404 while propagating backend error messages directly, mapped segment length and Mongoose `ValidationError` to clean HTTP 400 in `server/routes/folders.js`, and surfaced `err?.response?.data?.error` in `App.jsx` upload toasts. |
| `HEAD` | 2026-11-24 | **OTP Resend Routing & Post-Activation Reload Alignment:** Resolved Turnstile HTTP 400 rejection during OTP verification by routing `handleResendOtp` to dedicated rate-limited `/api/auth/resend-otp` in `AuthPage.jsx`, standardized post-activation navigation to hard reload (`window.location.href = dest`) to cleanly initialize HttpOnly cookies, and removed orphaned duplicate `client/src/pages/Auth.jsx`. |
| `HEAD` | 2026-11-24 | **In-Memory ArrayBuffer PDF Card Thumbnails:** Resolved Backblaze B2 HTTP 403 Forbidden errors on PDF card previews by replacing PDF.js URL Range requests with standard fetch ArrayBuffer decoding (`{ data: new Uint8Array(arrayBuffer) }`) and capped automatic thumbnail generation at 15 MB. |
| `HEAD` | 2026-11-24 | **Full-Client Cookie Auth & Production API_BASE_URL Alignment:** Audited and patched all remaining frontend modules across `client/src/` to guarantee `withCredentials: true` and `credentials: 'include'`, updated `config.js` to ensure `cloudguard.site` domains always route to `https://api.cloudguard.site`, removed invalid `Authorization: Bearer null` / `cookie-session` headers across 15+ components and utils, and aligned background polling banners with `cg_session_active` state. |
| `HEAD` | 2026-11-24 | **Profile Settings HttpOnly Cookie Auth, Plan State & Invoice Links:** Updated `ProfileSettings.jsx` to route all endpoints through dynamic `API_BASE_URL` with `withCredentials: true`, removed invalid Bearer headers, wired `cloudguard:subscription-updated` event listener to re-fetch subscription status and billing history, rendered canonical paid plan names (`Essential Vault (50 GB)`, `Pro Vault (100 GB)`, `Ultra Vault (200 GB)`) with appropriate controls across active/cancelled/past-due states, and updated invoice links to `${API_BASE_URL}/api/payments/invoice/:orderId`. |
| `HEAD` | 2026-11-24 | **Pricing HttpOnly Cookie Hydration & Cashfree Modal Checkout Integration:** Fixed Pricing plan clicks bouncing logged-in users to `/dashboard` by hydrating session state on mount via `GET /api/auth/me` (`withCredentials: true`), removing raw `localStorage` token dependencies, adding `AuthenticatedLoginRedirect` in `App.jsx` to preserve `?redirect=` target paths on `/login` routes, dynamically injecting the Cashfree v3 SDK, opening the Order Summary and Cashfree modal checkout (`redirectTarget: '_modal'`), and handling scheduled downgrades without page redirection. |
| `HEAD` | 2026-11-24 | **Same-Origin PDF.js Worker Asset Bundling & Persistent Data URL Cache:** Fixed PDF card thumbnails in My Files Grid View by importing `pdf.worker.min.mjs?url` via Vite for same-origin worker resolution, adding `withCredentials: false` to `pdfjsLib.getDocument()` to resolve S3 wildcard CORS failures, rendering page 1 to `<canvas>` at scale ~0.6–0.8 with white backdrop, and caching Base64 WebP data URLs in `pdfThumbnailCache` for instant zero-flicker re-renders across folder switches. |
| `HEAD` | 2026-11-24 | **Automated Client-Side HEIC/HEIF WebP Thumbnails & Backfill Engine:** Integrated `heic2any` browser-side decoding in `thumbnailHelper.js` with dynamic code-splitting chunking, detecting HEIC/HEIF by MIME regex or extension (even with empty/octet-stream types) and feeding JPEG blobs to 512px WebP `<canvas>` resize for upload finalization (`POST /api/files/finalize-upload`). Created one-time CLI backfill script `ai-service/backfill_heic_thumbnails.py` using `pillow_heif` + `PIL.Image` to generate 512px WebP thumbnails for legacy HEIC files in Backblaze B2 and update MongoDB `thumbnailKey`. |
| `HEAD` | 2026-11-24 | **Unified Preview Modal, Mobile Controls & Video Posters:** Unified media preview modals across `My Files` and `Photos` (`App.jsx`, `PhotosView.jsx`), enforcing locked container dimensions (`w-screen max-w-full`, `max-w-4xl max-h-[90vh]`), pinned Download + Close (`X`) header buttons, instant blurred video thumbnail posters, and a single centered loader clearing on playback ready. Added presigned `thumbnailUrl` generation in `GET /api/files` and `GET /api/files/:id/access` (`server/routes/files.js`). |
| `HEAD` | 2026-11-24 | **Admin Monitor API Base URL & requireAdmin User Lookup Normalization:** Fixed 404 on `GET /api/admin/overview` when opening `/monitor` on `https://cloudguard.site` by dynamically resolving `API_BASE_URL` to `https://api.cloudguard.site` in `AdminMonitor.jsx` with `withCredentials: true` and stripping invalid Bearer headers, and enhanced `requireAdmin.js` to support `id`, `_id`, `userId`, and `email` on `req.user` alongside `cg_auth_token` cookie fallback. |
| `HEAD` | 2026-11-24 | **Mobile Preview Truncation, 25-Min Signed-URL Prefetch Cache & Video Poster Wiring:** Prevented mobile preview modal header clipping on 360px–393px viewports in `App.jsx` and `PhotosView.jsx` via `min-w-0 flex-1 truncate` title with `title` tooltip and `shrink-0` button clusters, integrated module-level 25-minute `accessUrlCache` with JSON-only `onMouseEnter`/`onTouchStart` prefetching across cards, rows, and action menus, wired instant video poster frames (`posterUrl`, `playsInline`) into `PreviewVideo`, and added `loading="lazy"` + `decoding="async"` across preview thumbnails. |
| `HEAD` | 2026-11-24 | **Post-2FA Redirect Elimination & Storage Stats Endpoint Alignment:** Resolved post-2FA `/dashboard` -> `/login?expired=true` bounce by switching `handleVerify2FA` in `AuthPage.jsx` to full hard navigation (`window.location.href`), updating `fetchStorageStats` in `App.jsx` to hit cookie-authenticated `/api/files/storage-stats` (and adding `/api/auth/storage-stats`), exempting background stats from Axios 401 redirect trigger, and adding DevTools diagnostic logging (`[Auth Redirect Trigger]`). |
| `HEAD` | 2026-11-24 | **Cross-Subdomain 2FA Session & Production Cookie Domain Hardening:** Hardened `isProdDomain` in `server/utils/edgeAuth.js` with `referer` and `API_URL` checks for reliable `domain: '.cloudguard.site'` and `sameSite: 'none'` cookie scoping across proxies, modernized global `window.fetch` wrapper with `Headers` parser in `client/src/main.jsx`, unified `getAuthHeaders()` in `fetchStorageStats` (`App.jsx`), and enhanced `[Auth 401]` diagnostic logs in `auth.js`. |
| `HEAD` | 2026-11-24 | **2FA tokenVersion Normalization & Auth 401 Logging:** Standardized `tokenVersion: user.tokenVersion ?? 0` across all five auth endpoints (`/login`, `/google`, `/verify-otp`, `/verify-activation-otp`, `/2fa/verify-login`), normalized numeric comparison in `authMiddleware`, added structured `[Auth 401]` server logs, and hardened global `window.fetch` cross-subdomain credential injection. |
| `385b6e7` | 2026-11-24 | **Cross-Subdomain Credentials & Production Cookie Domain Hardening:** Enforced `credentials: 'include'` on cross-subdomain `fetch()` calls via global wrapper and explicit callers, removed invalid `Authorization` headers across all client components via `getAuthHeaders()`, and hardened `isProdDomain` in `server/utils/edgeAuth.js` to reliably set `domain: '.cloudguard.site'` across reverse proxies. |
| `832b5e7` | 2026-11-24 | **HttpOnly Cookie Request Hardening & Redirect Loop Fix:** Ensured credentialed requests (`withCredentials = true`) on all Axios requests, stripped invalid `Bearer null` / `cookie-session` headers, added raw cookie header fallback parsing in `auth.js`, and purged session keys on 401 / `expired=true` to break dashboard redirect loops. |
| `c924fd6` | 2026-11-24 | **Active Auth Page Turnstile Integration:** Wired env-gated Cloudflare Turnstile bot verification (`VITE_TURNSTILE_SITE_KEY`), auto-reset, and session token hygiene into `client/src/pages/AuthPage.jsx` (the active component mounted at `/login` in `App.jsx`). |
| `HEAD` | 2026-11-24 | **Cloudflare Turnstile Bot Defense (Phase 4):** Added env-gated Turnstile verification (`verifyTurnstileToken`) to register, login, and forgot-password routes with 4000ms timeout, fail-open dev rollout, dynamic dark-theme widget in `Auth.jsx`, and Google OAuth exemption. |
| `7fc5abb` | 2026-11-24 | **Repeat Trial & Refund Cycling Prevention (Phase 3):** Implemented DPDP-compliant zero-PII salted HMAC-SHA256 deletion log (`DeletedAccountLog`), consumed-trial gating on re-registration (`storageLimit: 0`), and persistent refund claim tracking in `payments.js`. |
| `99cb172` | 2026-11-23 | **HttpOnly Session Auth Migration & CSRF Guard (Phase 2):** Migrated primary API session JWT from localStorage to HttpOnly SameSite=None cookie (`cg_auth_token`) with Origin CSRF protection, Bearer header fallback, tokenVersion revocation, and `cg_session_active` client state. |
| `2a2bf10` | 2026-11-23 | **Security Hardening & Documentation Sync (Phase 1):** Enforced strict tenant folder ownership on upload init (`/presigned-url` and `/multipart/init`), explicitly bound AI microservice to loopback (`127.0.0.1:8000`), wrote comprehensive public `README.md` with mandatory auto-update rule, and synchronized `DESIGN.md`. |
| `07c8a58` | 2026-11-23 | **Multipart 16 MB Chunking & 6-Stream Concurrency:** Set adaptive 10–16 MB chunk sizing in `files.js` and 6 concurrent streaming workers in `UploadContext.jsx` for sustained mobile throughput. |
| `54c0f43` | 2026-11-23 | **Instant Frame-1 Video Playback & Context Documentation Sync:** Replaced `autoPlay` with `preload="metadata"` + `onLoadedData` play trigger, `posterUrl` fallback, non-blocking buffering overlay in `FilePreviewModal.jsx`, and synchronized `PROJECT_CONTEXT.md`, `AGENTS.md`, and `DESIGN.md`. |
| `e149da3` | 2026-11-23 | **Video Preload Optimization:** Switched video preview preload from auto to metadata. |
| `aef763b` | 2026-11-23 | **CDN Edge Media Credentials:** Added `crossOrigin="use-credentials"` to `<video>` and `<img>` tags for `files.cloudguard.site` and scoped `cg_vault_session` to `.cloudguard.site`. |
| `fe3d972` | 2026-11-23 | **CDN Edge Authentication (`cg_vault_session`):** Hardened `files.cloudguard.site` with HMAC-SHA256 HttpOnly session cookie, tenant path isolation, and reduced presigned GET TTL (300s/60s). |
| `bc01993` | 2026-11-23 | **Single-Scrollbar DOCX Preview Modal:** Added in-memory client-side `.docx` preview with `jszip` and eliminated nested inner document sheet scrollbars. |
| `14be812` | 2026-11-23 | **AI Malware Scan 512 MB Threshold:** Restored 512 MB static PE scan cap, marking larger files `unverified` with responsive status badges. |
| `a37b38e` | 2026-11-20 | **Account Lockout, MX Verification, & Upload Colon Normalization:** Added 15-minute account lockout after 7 failed password attempts, replaced static email allowlist with disposable blocklist + DNS MX resolution (2500ms timeout fail-open), auto-normalized macOS/Linux colons to hyphens on uploads, and synced reactive name character filtering in Auth forms. |
| `4ecf19c` | 2026-11-20 | **Defense-in-Depth Input Sanitization & Character Policy:** Created centralized `sanitize.js` middleware with recursive NoSQL ($ and .) key stripping, control-character cleaner, raw password preservation, display name constraints (2..60, no < > { } [ ] ;), vault item constraints (1..120, no filesystem forbidden chars), and search query length caps. |
| `a42217f` | 2026-11-20 | **Opt-In TOTP Two-Factor Authentication (2FA):** Implemented RFC 6238 TOTP 2FA with AES-256-GCM encrypted secrets, 8 single-use hashed recovery backup codes, profile setup & disable workflows, and login challenge screen. |
| `bc44968` | 2026-11-20 | **Scrollbar-Free Sticky Legal TOC:** Completely eliminated inner sidebar scrollbars and pinned left TOC sidebar at `lg:top-20 lg:self-start` with compact spacing fitting ~600px viewports. |
| `42052ed` | 2026-11-20 | **Legal TOC Sticky Layout Fix:** Resolved broken sticky behavior on Privacy Policy and Terms of Service via `overflow-x: clip`, `lg:self-start`, `scroll-mt-24`, and unconstrained normal-viewport sidebar height. |
| `1999bbc` | 2026-11-20 | **Route-Aware Canonical SEO Updater:** Added dynamic canonical link and robots meta updater in `App.jsx` for public routes vs. private `noindex` paths. |
| `2d45ccf` | 2026-11-20 | **Security Architecture Standardization:** Replaced inaccurate zero-knowledge claims across UI copy with AES-256 vault encryption at rest and Zero-Trust access control, clarifying the non-E2EE rationale required for AI malware inspection. |
| `1408c6e` | 2026-11-20 | **Single Global Page Scrollbar:** Removed inner vertical scrollbars from file list containers via `overflow-visible md:overflow-x-auto` and global base CSS rules. |
| `0cd9831` | 2026-11-20 | **Menu Stacking & Emerald Selection:** Fixed `⋮` dropdown z-index clipping (`z-50`), unified `emerald-500` selection styling across all tabs, and enabled card previews in Bin. |
| `77f05ba` | 2026-11-20 | **Always-Visible Action Buttons:** Made `⋮` three-dots menus high-contrast and permanently visible across desktop and mobile. |
| `fa9ccbc` | 2026-11-20 | **B2 WebP Thumbnail Wiring:** Wired pre-generated Backblaze B2 thumbnails into My Files and Recents with zero full-size image downloads. |
| `4abb51f` | 2026-11-20 | **Client-Side Card Preview Generator:** Added `cardPreviewGenerator.js` with PDF.js canvas rendering, 2 KB HTTP Range text extraction, and video frame capture. |
| `c6517db` | 2026-11-20 | **Unified Grid/List Toggle:** Added unified Grid/List toggle for both Folders and Files across My Files and Recents with Google Drive-style document cards. |
| `a36bada` | 2026-11-20 | **Lightbox Speed Optimizations:** Added eager WASM worker pre-warming, two-stage neighbor preloading (150ms delay), and `img.decode()` off-screen rendering. |
| `6955e5e` | 2026-11-20 | **HEIC Decode Robustness:** Fixed worker fallback regression and prevented premature abort on large HEIC images. |
| `2fa3f29` | 2026-11-20 | **Worker Queue Deadlock Fix:** Implemented bulletproof `settle()` guard and active-job abort (terminate and respawn) in `heicDecoder.js`. |
| `5e9456d` | 2026-11-20 | **Dedicated HEIC Web Worker:** Offloaded `libheif-js` WebAssembly decoding to `heicWorker.js` with priority queuing and a 2048px max-edge cap. |
| `b3d1b0e` | 2026-11-19 | **Photos Lightbox LRU Cache:** Implemented bounded 25-item LRU session cache and in-flight Promise deduplication in `FilePreviewModal.jsx`. |
| `c07a56b` | 2026-11-18 | **Upload Thumbnail Pipeline:** Client-side 320px WebP thumbnail extraction during upload saving directly to Backblaze B2. |
