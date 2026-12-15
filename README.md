# 🌆 Cờ Tỷ Phú 3D · Đế Chế Kinh Doanh AI (Tycoon Empire 3D)

Trò chơi **Cờ Tỷ Phú 3D** trên trình duyệt xây dựng bằng **Three.js + Vite + WebSocket**, hỗ trợ **song ngữ thuần Việt / Tiếng Anh (VI / EN)**, chơi mượt **2–8 người cùng bạn bè**, hệ thống **Map Pack theo quốc gia** (Việt Nam Du Ký, Nhật Bản, Châu Âu, Đế Chế Kinh Doanh) và đối thủ **DeepSeek AI**.

> Forked from [hencter/monopoly-3d-ai](https://github.com/hencter/monopoly-3d-ai) (MIT License © 2026 hencter).

## ✨ Tính năng nổi bật

- **Song ngữ VI / EN trực tiếp**: Mặc định Tiếng Việt với font **Be Vietnam Pro**, đổi ngôn ngữ tức thì bằng nút `🇻🇳 VI | EN` ở góc trên phải (cập nhật cả giao diện, bàn cờ 3D, tiền tệ và hội thoại AI).
- **Hệ thống Modular Map Pack & Tiền tệ theo quốc gia**:
  - 🇻🇳 **Việt Nam Du Ký** (`₫` VNĐ): 40 ô địa danh (Sa Pa, Hạ Long, Hà Nội, Huế–Hội An, Đà Nẵng, Nha Trang–Đà Lạt, TP.HCM, Phú Quốc; Ga Hà Nội, Nội Bài, Cảng Hải Phòng, Tân Sơn Nhất).
  - 🇯🇵 **Nhật Bản Du Ký** (`¥` JPY) · 🇪🇺 **Châu Âu Cổ Điển** (`€` EUR) · 💼 **Đế Chế Kinh Doanh** (`Ŧ`).
  - Dễ dàng mở rộng thêm bản đồ các nước khác dưới `src/maps/`.
- **2 Chế độ chơi linh hoạt**:
  - 🎉 **Party Mode (Chơi nhanh cùng bạn bè)**: Giao diện gọn nhẹ, tập trung mua đất – xây nhà – đấu giá – thẻ chiến thuật, giới hạn 45s/lượt chống AFK.
  - 💼 **Tycoon Mode (Kinh tế nâng cao)**: Đầy đủ Chứng khoán (biểu đồ nến Canvas 2D tự viết, không phụ thuộc thư viện bên thứ 3), Lập công ty IPO, Chu kỳ ngành, Ngân hàng, Chợ đen.
- **Đấu trực tuyến 2–8 người (Single-port HTTP + WebSocket)**:
  - Tạo phòng 4 ký tự, **Copy link mời (`?room=XXXX`)**, nút Sẵn sàng (Ready), chọn Map & Chế độ ở sảnh, tự động kết nối lại (`sessionToken`) và animation di chuyển song song cho 8 người.
- **Đồ họa 3D mượt mà**:
  - 8 màu tương phản cao + 8 quân cờ 3D riêng biệt (hỗ trợ nạp model `.glb` tùy chỉnh tại `public/models/`), ánh sáng PBR (`ACESFilmicToneMapping` + `RoomEnvironment`), nhãn ô in phẳng 512×512 trực tiếp lên mặt bàn không che khuất, kỳ quan 3D cho công trình cấp 5.

## 🚀 Chạy dự án

```bash
npm install
```

### 1. Chế độ phát triển (Dev)
```bash
npm run server   # Terminal 1: WebSocket + HTTP server (:8081)
npm run dev      # Terminal 2: Vite dev server (http://localhost:5173)
```

### 2. Chế độ Production 1-port (Chơi ngay với bạn bè qua mạng)
```bash
npm run build
npm run server   # Mở http://localhost:8081 (phục vụ cả web + /ws trên 1 port)
```

Để mời bạn bè ngoài mạng LAN trong 30 giây:
```bash
cloudflared tunnel --url http://localhost:8081
```
Sau đó gửi link HTTPS được tạo kèm nút **Copy Link Mời** trong phòng cho bạn bè.

### 3. Deploy nhanh lên K3s / Kubernetes + Cloudflare Tunnel
Xem hướng dẫn chi tiết tại **[docs/DEPLOY-K8S.md](docs/DEPLOY-K8S.md)** (build image local + 1 lệnh `bash scripts/deploy-k8s.sh`).

## 🧪 Kiểm thử

```bash
npm run build    # Build production
npm run sim      # 300 ván mô phỏng không giao diện (kiểm tra luật & cân bằng)
```

## 📄 Giấy phép (License)

Copyright 2026 **Torin**.

Dự án được phát hành theo giấy phép **Apache License 2.0** — xem chi tiết tại [LICENSE](LICENSE) và [NOTICE](NOTICE).

Bản gốc (Upstream): [https://github.com/hencter/monopoly-3d-ai](https://github.com/hencter/monopoly-3d-ai) (MIT License, Copyright © 2026 hencter).
