<div align="center">

# 🌆 CỜ TỶ PHÚ 3D · TYCOON EMPIRE 3D

**Game Cờ Tỷ Phú 3D tương tác trên trình duyệt · Song ngữ Việt / Anh (VI / EN) · Đấu trực tuyến 2–8 người · Hệ thống Map Pack theo quốc gia · Đối thủ DeepSeek AI**

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/Three.js-0.182-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22+-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![K3s / Docker](https://img.shields.io/badge/Deploy-Docker_%7C_K3s_%7C_Cloudflare-2496ED?logo=kubernetes&logoColor=white)](docs/DEPLOY-K8S.md)
[![Languages](https://img.shields.io/badge/i18n-Ti%E1%BA%BFng_Vi%E1%BB%87t_%7C_English-f0c75e)](#)

[🚀 Chơi ngay / Cài đặt](#-chạy-nhanh-quick-start) · [🗺️ Bản đồ (Map Packs)](#%EF%B8%8F-hệ-thống-bản-đồ-modular-map-packs) · [🌐 Đấu trực tuyến](#-chơi-cùng-bạn-bè-28-người) · [☸️ Deploy K3s / K8s](docs/DEPLOY-K8S.md) · [📄 Giấy phép](#-giấy-phép--ghi-nhận-bản-gốc)

</div>

---

## ✨ Điểm nổi bật

| Tính năng | Mô tả |
|---|---|
| 🇻🇳 **Thuần Việt & Song ngữ VI / EN** | Mặc định Tiếng Việt với font **Be Vietnam Pro**, nút **`🇻🇳 VI \| EN`** chuyển ngôn ngữ tức thì giữa ván (cập nhật toàn bộ UI, bàn cờ 3D, tiền tệ và hội thoại AI). |
| 🗺️ **Modular Map Packs** | Kiến trúc bản đồ dạng plugin theo quốc gia, tự đổi tiền tệ, bảng màu, bộ thẻ Cơ Hội / Khí Vận và kỳ quan 3D. Dễ dàng thêm bản đồ nước mới chỉ với 1 file dữ liệu. |
| 🎉 **2 Chế độ: Party & Tycoon** | **Party Mode** (chơi nhanh cùng bạn bè: đổ xúc xắc giành lượt đi trước, mua đất, xây nhà, đấu giá, 23 thẻ chiến thuật WebP) và **Tycoon Mode** (kinh tế chuyên sâu: Chứng khoán K-line & bán khống, IPO công ty, Chu kỳ ngành, Ngân hàng, Chợ đen đăng bán trực tiếp từ tay). |
| 🌐 **Multiplayer 2–8 người (Đồng bộ 100% với Offline)** | Kiến trúc **1-port HTTP + WebSocket**, dùng chung lõi `Engine.run()` với Offline: đổ xúc xắc giành lượt đi trước, chơi tuần tự từng lượt khóa cứng theo `activeSeat`, đếm ngược chống AFK, **bot auto chơi tốc độ cao (~1s/lượt) khi có người mất kết nối**, **Rejoin 1-click (`sessionToken`)**, **tự động chuyển chủ phòng khi Host thoát**, tối ưu giảm ping (`TCP_NODELAY`, lean state snapshot). |
| 🗺️ **Tương tác Bản đồ 3D trực quan** | Chọn mục tiêu **trực tiếp trên bàn cờ 3D** có khung phát sáng & mũi tên định vị (`Phá dỡ` kèm hộp thoại chi tiết giá/tiền thuê, `Dịch chuyển`, `Hoán đổi`), thông báo nổi khi qua Khởi Hành / trả tiền thuê, và **nhãn trạng thái buff/debuff** trực tiếp trên thẻ người chơi. |
| 🎨 **Đồ họa 3D PBR & Tối ưu 60fps** | Three.js với `ACESFilmicToneMapping` + `RoomEnvironment`, 8 quân cờ 3D riêng biệt (hỗ trợ `.glb`), bộ 23 thẻ bài WebP siêu nhẹ (512px), chia tách bundle `three-vendor`, tự tạm dừng render khi ẩn tab, giới hạn tin chạy ngang & giao diện HUD gọn nhẹ giữ 60fps ổn định. |
| 📈 **Bảng Chứng Khoán Terminal 0-dependency** | Biểu đồ nến Nhật (Candlestick) tự viết 100% bằng HTML5 Canvas 2D HiDPI, **theo dõi giá vốn bình quân (`AVG`) vẽ trực tiếp trên biểu đồ nến**, thanh tổng quan danh mục & **Lãi/Lỗ tạm tính (`P&L`, `%`)**, bộ lọc mã (Tất cả / Đang nắm giữ / Giao dịch được), ước tính giá trị lệnh & hộp thoại xác nhận Bán khống tùy biến. |
| 🔐 **CSPRNG & Bảo mật Production** | Xúc xắc & xáo bài dùng **CSPRNG cấp hệ điều hành** (`crypto.getRandomValues` + Rejection Sampling chống lệch xác suất & chống ghi đè), HTTP security headers, giới hạn payload/rate-limit WebSocket, graceful `SIGTERM` và Kubernetes security hardening. |
| 📖 **Hướng dẫn chơi tích hợp** | Tab **📖 Hướng dẫn** chi tiết ngay trong **⚙️ Cài đặt** (6 chuyên mục: Cơ bản, Đất & Bán/Thế chấp, Chứng khoán, Ngân hàng & Công ty, Thẻ & Đời sống, Phím tắt & Mẹo). |
| 🤖 **DeepSeek AI (tùy chọn)** | Hỗ trợ nối DeepSeek API (chế độ Offline) để AI tự ra quyết định mua đất, thương lượng, bình luận theo ngôn ngữ đang chọn; tự động dùng chiến thuật nội bộ khi không nhập API Key hoặc chơi Online. |

---

## 🗺️ Hệ thống bản đồ (Modular Map Packs)

| Bản đồ | Mã | Tiền tệ | Địa danh / Chủ đề tiêu biểu |
|---|---|---|---|
| 🇻🇳 **Việt Nam Du Ký** *(mặc định)* | `vietnam` | `₫` (VNĐ) | Sa Pa – Fansipan, Vịnh Hạ Long, Phố Cổ Hà Nội, Huế – Hội An, Cầu Rồng – Cầu Vàng Đà Nẵng, Nha Trang – Đà Lạt, Chợ Bến Thành – Landmark 81, Phú Quốc; Ga Hà Nội, Nội Bài, Cảng Hải Phòng, Tân Sơn Nhất |
| 🇯🇵 **Nhật Bản Du Ký** | `japan` | `¥` (JPY) | Hokkaido, Hakone, Kyoto, Nara, Osaka, Hiroshima, Núi Phú Sĩ, Shibuya – Ginza – Shinjuku, Okinawa |
| 🇪🇺 **Châu Âu Cổ Điển** | `europe` | `€` (EUR) | Prague, Vienna, Amsterdam, Barcelona, Rome, Zurich, London, Paris |
| 💼 **Đế Chế Kinh Doanh** | `classic-biz` | `Ŧ` (Đồng Tỷ Phú) | Nông nghiệp, TMĐT, Giải trí, Năng lượng mới, Sinh học, Bán dẫn, Trí tuệ Nhân tạo, FinTech |

> **Mở rộng thêm bản đồ nước khác**: tạo file mới trong `src/maps/world/<country>.js` theo mẫu `src/maps/schema.js` và đăng ký 1 dòng trong `src/maps/registry.js`.

---

## 🏗️ Kiến trúc hệ thống

```mermaid
flowchart LR
  subgraph Client["Trình duyệt (Vite + Three.js 0.182)"]
    UI["UI / Lobby / HUD (VI-EN)"]
    Stock["Canvas 2D Candlestick Chart"]
    World["3D World (PBR + GLTFLoader + Flat-baked Tiles)"]
    Net["Online Client (Auto-reconnect + Turn Sync)"]
  end

  subgraph Core["Shared Core (Headless ESM)"]
    Maps["Map Pack Registry (VN / JP / EU / Biz)"]
    State["GameState, CSPRNG & Engine.run()"]
    AI["AI Brain (Local + DeepSeek)"]
  end

  subgraph Server["Single-Port Server (:8081)"]
    HTTP["Static dist/ + Security Headers + /health"]
    WS["WebSocket Rooms (/ws) + Turn-Based Engine + Anti-AFK"]
  end

  Client --> Core
  Server --> Core
  Net <-->|WSS / WS| WS
  HTTP -->|HTTPS via Cloudflare Tunnel| Client
```

```text
co-ty-phu/
├─ src/
│  ├─ i18n/        # Bộ chuyển ngôn ngữ + locales/vi.js, en.js (thêm ngôn ngữ = thêm 1 file, xem docs/I18N.md)
│  ├─ maps/        # Hệ thống Map Pack (vietnam, classic-biz, world/japan, world/europe)
│  ├─ core/        # GameState (+ rules/ theo mảng luật), Engine, CSPRNG (rng.js), GameClock — chạy cả Browser & Node.js
│  ├─ three/       # world.js (lõi 3D) + world/ (bàn cờ, quân cờ, xúc xắc, camera, …) & assetLoader.js
│  ├─ ui/          # ui.js (lõi) + HUD, prompts, pickers, modal, panels/ (ngân hàng, công ty, …)
│  ├─ adapter/     # Luồng AI cuối lượt, dùng thẻ & giao dịch cho chế độ chơi offline
│  ├─ net/         # WebSocket client, invite link ?room=, auto-reconnect
│  ├─ llm/         # DeepSeek API client & AI nhân cách song ngữ
│  └─ util/        # applyMixins (ghép class lớn từ nhiều file tính năng)
├─ server/         # Server HTTP + WebSocket 1 cổng (:8081): server.mjs, protocol, room, ops, trade, …
├─ k8s/            # Manifests Kubernetes / K3s (Namespace, Deployment, Service, Ingress)
├─ scripts/        # deploy-k8s.sh, gen-symbol-index.mjs (tạo docs/SYMBOLS.md), …
└─ docs/           # MODULES.md (tính năng → file), SYMBOLS.md (chỉ mục hàm), hướng dẫn deploy K3s
```

> 🤖 **Dành cho AI / người mới:** đọc [`AGENTS.md`](AGENTS.md) trước, rồi [`docs/MODULES.md`](docs/MODULES.md) để biết mỗi tính năng nằm ở file nào và [`ARCHITECTURE.md`](ARCHITECTURE.md) cho luồng dữ liệu offline / online.

---

## 🚀 Chạy nhanh (Quick Start)

```bash
git clone https://github.com/torintran/co-ty-phu.git
cd co-ty-phu
npm install
```

### 1. Chế độ phát triển (Dev)
```bash
npm run server   # Terminal 1: HTTP + WebSocket server (:8081)
npm run dev      # Terminal 2: Vite dev server (http://localhost:5173)
```

### 2. Chế độ Production 1-port (Khuyên dùng)
```bash
npm run build
npm run server   # Mở http://localhost:8081 (phục vụ cả UI + WebSocket /ws)
```

---

## 🌐 Chơi cùng bạn bè (2–8 người)

- **Cách 1 — Chạy nhanh từ máy cá nhân (30 giây)**:
  ```bash
  npm run build && npm run server
  # Terminal khác:
  cloudflared tunnel --url http://localhost:8081
  ```
  Gửi link HTTPS cho bạn bè hoặc bấm **Copy Link Mời (`?room=XXXX`)** ngay trong phòng chờ.

- **Cách 2 — Deploy lên K3s / Kubernetes + Cloudflare Tunnel (1 lệnh)**:
  ```bash
  bash scripts/deploy-k8s.sh
  ```
  Trỏ Cloudflare Tunnel về `http://co-ty-phu.co-ty-phu.svc.cluster.local:80`.  
  Xem hướng dẫn chi tiết tại **[docs/DEPLOY-K8S.md](docs/DEPLOY-K8S.md)**.

---

## ⌨️ Phím tắt & Điều khiển

| Thao tác | Chức năng |
|---|---|
| **Kéo chuột / Cuộn** | Xoay góc nhìn 3D / Thu phóng bàn cờ |
| **`W` `A` `S` `D`** (+ `Shift`) | Di chuyển camera tự do (giữ `Shift` tăng tốc) |
| **Nhấp đúp màn hình** | Chế độ góc nhìn tự do (`Esc` để thoát) |
| **`F`** | Đổi chế độ camera (Theo dõi / Toàn bàn / Tự do) |
| **`Space`** | Tung xúc xắc (khi đến lượt) |
| **`M`** | Bật / tắt âm thanh |
| **`Esc`** | Đóng hộp thoại / Hủy chọn ô trên bản đồ 3D |
| **Nhấp ô đất 3D** | Xem chi tiết ô đất (hoặc chọn trực tiếp mục tiêu khi dùng thẻ Phá dỡ / Dịch chuyển / Hoán đổi) |

---

## 🧪 Kiểm thử

```bash
npm run build        # Kiểm tra đóng gói production (Vite + tách chunk three-vendor)
npm run test:rules   # 24 unit/regression tests luật chơi, CSPRNG, Chợ Đen, Chứng khoán, Online
npm run test:i18n    # Kiểm tra đồng bộ 100% key & placeholder song ngữ VI / EN
npm run sim          # Chạy mô phỏng 300 ván không giao diện (2–34 người, kiểm tra invariant)
npm run net-sim      # Kiểm thử server WebSocket thật + 2 client + 2 AI (đổ giành lượt & khóa lượt)
```

---

## 📄 Giấy phép & Ghi nhận bản gốc

Copyright © 2026 **Torin**.  
Phát hành theo giấy phép **Apache License 2.0** — xem chi tiết tại [LICENSE](LICENSE) và [NOTICE](NOTICE).

Dự án này là bản fork và phát triển mở rộng từ **[hencter/monopoly-3d-ai](https://github.com/hencter/monopoly-3d-ai)** (MIT License, Copyright © 2026 hencter).
