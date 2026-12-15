# 🚀 Hướng dẫn Deploy nhanh lên K3s / Kubernetes + Cloudflare Tunnel

Tài liệu này hướng dẫn build image local và triển khai **Cờ Tỷ Phú 3D** lên **k3s / Kubernetes** chỉ bằng 1 lệnh bash. Ứng dụng chạy kiến trúc **1-port** (`:8081`) phục vụ đồng thời giao diện web tĩnh (`dist/`), WebSocket (`/ws`) và health check (`/health`).

---

## 1. Yêu cầu trên server
- `git`, `docker`, `kubectl` (hoặc `k3s`)
- Quyền truy cập cluster (với k3s mặc định là `/etc/rancher/k3s/k3s.yaml`)

## 2. Clone & Deploy trong 1 lệnh

```bash
git clone https://github.com/torintran/co-ty-phu.git
cd co-ty-phu

# Nếu chạy trên k3s với user chưa cấu hình ~/.kube/config:
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml

# Build image local, tự import vào k3s/containerd và deploy
bash scripts/deploy-k8s.sh
```

### Script `scripts/deploy-k8s.sh` tự động làm gì?
1. Build Docker image multi-stage từ `Dockerfile` (mặc định `co-ty-phu:local`).
2. Tự nhận diện môi trường K8s hiện tại:
   - **k3s**: `docker save` → `k3s ctr images import -`
   - **microk8s**: `docker save` → `microk8s ctr image import -`
   - **kind / minikube / k3d**: tự nạp image vào cluster tương ứng
   - **Docker Desktop / Rancher Desktop**: dùng trực tiếp local Docker daemon
   - **containerd (`ctr`)**: import vào namespace `k8s.io`
3. Apply `k8s/namespace.yaml`, `k8s/deployment.yaml`, `k8s/service.yaml`.
4. `kubectl rollout restart` và chờ pod chuyển trạng thái `Ready` (kiểm tra qua `/health`).

---

## 3. Kết nối Cloudflare Tunnel (Public HTTPS + WebSocket)

Trong **Cloudflare Zero Trust → Networks → Tunnels → Public Hostname**:
- **Public Hostname**: ví dụ `cotyphu.yourdomain.com`
- **Service Type**: `HTTP`
- **URL**:
  ```text
  co-ty-phu.co-ty-phu.svc.cluster.local:80
  ```

> Client tự nhận giao thức `wss://<domain>/ws` khi mở qua HTTPS. Bạn bè chỉ cần mở link mời `?room=XXXX` là vào phòng chơi trực tuyến 2–8 người ngay, không cần nhập IP hay port.

---

## 4. Cập nhật phiên bản mới

Khi có code mới trên GitHub, chỉ cần pull và chạy lại đúng 1 lệnh:

```bash
cd co-ty-phu
git pull origin main
bash scripts/deploy-k8s.sh
```

---

## 5. Tùy chọn nâng cao (Biến môi trường)

| Biến | Mặc định | Mô tả |
|---|---|---|
| `IMAGE_NAME` | `co-ty-phu` | Tên image (hoặc kèm registry, vd `ghcr.io/torintran/co-ty-phu`) |
| `IMAGE_TAG` | `local` | Tag của image |
| `NAMESPACE` | `co-ty-phu` | Namespace Kubernetes |
| `PUSH_IMAGE` | `false` | Đặt `true` để push image lên registry thay vì import local |
| `APPLY_INGRESS` | `false` | Đặt `true` để apply thêm `k8s/ingress.yaml` (NGINX Ingress) |

Ví dụ dùng NGINX Ingress hoặc push lên registry riêng:
```bash
# Kèm NGINX Ingress
APPLY_INGRESS=true bash scripts/deploy-k8s.sh

# Push lên GHCR / Docker Hub rồi deploy lên cluster nhiều node
IMAGE_NAME=ghcr.io/torintran/co-ty-phu IMAGE_TAG=v1.0.0 PUSH_IMAGE=true bash scripts/deploy-k8s.sh
```

---

## 6. Kiểm tra & xử lý sự cố nhanh

```bash
# Xem trạng thái pod & service
kubectl -n co-ty-phu get pods,svc

# Xem log server (HTTP + WebSocket rooms)
kubectl -n co-ty-phu logs -f deploy/co-ty-phu

# Test health check nội bộ
kubectl -n co-ty-phu port-forward svc/co-ty-phu 8081:80
curl http://localhost:8081/health
```

- **Lưu ý kiến trúc**: `k8s/deployment.yaml` giữ `replicas: 1` với chiến lược `Recreate` vì danh sách phòng chơi online lưu trực tiếp trong RAM của server WebSocket (tránh tình trạng nhiều pod không thấy phòng của nhau).
