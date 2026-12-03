# Didicrew DevOps Control Plane (`devops-infra`)

Hệ thống quản trị hạ tầng, CI/CD, bảo mật truy cập và cơ sở dữ liệu tập trung cho hệ sinh thái **Didicrew / Didinova** (`devops.didinova.com`, `elevator.didinova.com`, OneERP, VideoCrew).

---

## 1. Kiến trúc tổng thể

```mermaid
flowchart LR
    Internet["Admin / Developer / Tester"] -->|HTTPS| CF["Cloudflare WAF & Tunnel<br/>(didicrew-cloudflared)"]
    CF -->|devops.didinova.com| FE["Next.js Portal<br/>(didicrew-devops-portal :4000)"]
    CF -->|elevator.didinova.com| GameNginx["Elevator View Nginx<br/>(elevator-view :8083)"]

    FE -->|Internal Proxy /api/*| BE["Express API Backend<br/>(didicrew-devops-backend :4001)"]
    GameNginx -->|auth_request /_game_auth| BE

    BE -->|Docker Socket| Docker["Docker Engine<br/>(Containers & Logs)"]
    BE -->|HTTP + Secret| Runner["Windows Host CI/CD Runner<br/>(cicd_runner.py :4002)"]
    BE -->|PostgreSQL| DB1["oneerp-application-db-1<br/>(devops_portal, elevator_survival, company)"]
    BE -->|PostgreSQL| DB2["videocrew-db<br/>(didicrew)"]
    BE -->|SMTP TLS| Mail["Gmail SMTP<br/>(2FA OTP & Tester Notify)"]
```

---

## 2. Các phân hệ nghiệp vụ

### A. Xác thực, 2FA Thiết bị mới & Multi-Role RBAC (`/login`, `/admin`)
- **Đăng nhập không phân biệt hoa/thường** cho `username` hoặc `email`, mật khẩu băm `bcrypt`.
- **Device Trust & 2FA OTP:** Khi đăng nhập từ thiết bị lạ (`User-Agent` / `IP` chưa được duyệt), hệ thống tạo bản ghi `devops_trusted_devices` (`PENDING`) và gửi mã **OTP 6 số** qua email. Sau khi xác thực thành công, thiết bị được lưu `APPROVED`.
- **Multi-Role RBAC:** Mỗi tài khoản có thể được gán **nhiều quyền cùng lúc** (`roles TEXT[]`) với 4 cấp quyền:

| Role | Mô tả quyền hạn | Tab được phép truy cập |
|---|---|---|
| `VIEWER` | Chỉ xem giám sát cơ bản & logs | Overview, Containers (RO), Live Logs, API Health |
| `DEVELOPER` | Thao tác DB dự án & kích hoạt deploy | Quyền của Viewer + **Database Explorer** (RW dự án), **CI/CD Pipelines** (Xem & Deploy) |
| `OPERATOR` | Vận hành hạ tầng & kiểm soát truy cập game | Quyền của Developer + Containers (Start/Stop/Restart), Domain Traffic, Cloudflare Tunnel, **Game Access Control**, **Auth & Audit Logs** (IP, Devices, Audit) |
| `SUPER_ADMIN` | Toàn quyền hệ thống | Toàn bộ tab + Tạo/Sửa multi-role user, DB `devops_portal`, câu lệnh `CREATE`/`ALTER`/`DROP`, xóa CI/CD repo |

- **Audit Trail:** Mọi hành động nhạy cảm (đăng nhập, duyệt thiết bị, sửa user, thêm/xóa IP, sửa/xóa/truncate DB, deploy CI/CD) đều được ghi vào `devops_audit_logs`.

### B. Kiểm soát truy cập Game & Tester Self-Registration (`/game-access`, `/request-access`)
- **Cổng bảo vệ kín cho `elevator.didinova.com`:** Nginx của `elevator-view` sử dụng `auth_request` gọi nội bộ sang `/api/game-gate/check`. IP chưa có trong `devops_allowed_ips` nhận `403` trắng hoàn toàn, không lộ giao diện hay tài nguyên game.
- **Tự động thu thập Dual-Stack IP (IPv4 + IPv6):** Nút `+ Add My Current IP` trong `/game-access` tự gọi `/api/admin/my-ip` kết hợp `apiify` để thêm đồng thời cả IPv4 và IPv6 của thiết bị.
- **Luồng Tester tự đăng ký:**
  1. Tester truy cập trang công khai tách biệt `https://devops.didinova.com/request-access` (nhập Email, Tên, Ghi chú thiết bị).
  2. Trang tự động phát hiện cả **IPv4** và **IPv6** (nếu có) và gửi lên `POST /api/game-gate/request-access` (rate-limit 60s).
  3. Yêu cầu vào hàng đợi `PENDING` tại tab **Game Access Control** (`/game-access`).
  4. Admin bấm **Approve** (hoặc **+ /64** cho IPv6 di động): hệ thống tự thêm email vào `devops_game_whitelist`, thêm IP vào `devops_allowed_ips`, ghi audit log và gửi email thông báo kèm link vào game.

### C. Database Explorer & ER Diagram (`/database`)
- Kết nối trực tiếp tới 4 database trên 2 cụm PostgreSQL (`elevator_survival`, `company`, `didicrew`, và `devops_portal` chỉ dành cho `SUPER_ADMIN`).
- **Tab Data & Schema:** Duyệt phân trang, tìm kiếm xuyên cột, sắp xếp, sửa/xóa nhanh từng dòng theo Primary Key, **Truncate Table** (yêu cầu nhập đúng tên bảng để xác nhận).
- **Tab SQL Console:** Hỗ trợ `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` (chặn multi-statement `;`, ép `statement_timeout = 5000ms`, giới hạn 200 dòng, yêu cầu xác nhận khi `UPDATE`/`DELETE` thiếu `WHERE` hoặc lệnh phá hủy).
- **Tab ER Diagram:** Vẽ sơ đồ bảng (`PK`, `FK`) và đường nối khóa ngoại trực quan; hỗ trợ **kéo thả bảng**, **kéo nền để pan** (`Space + Drag`), **zoom `25%–200%`** (`Ctrl + Scroll`, `Ctrl + +/-/0`), **`Fit`**, **`Keys Only`**, tìm bảng nhanh, **Fullscreen** và **Copy Mermaid ERD**.

### D. CI/CD Pipelines & Host Runner (`/cicd`, `runner/cicd_runner.py`)
- Quản lý danh sách repository GitHub, tạo Webhook Secret (xác thực chữ ký `X-Hub-Signature-256`), hoặc kích hoạt build/deploy thủ công.
- `devops-backend` giao tiếp với `cicd_runner.py` chạy trên Windows Host (port `4002`) để pull code và chạy `docker compose up -d --build`.

### E. Observability (`/`, `/containers`, `/logs`, `/traffic`, `/api-health`, `/tunnel`)
- Theo dõi CPU/RAM/Status container qua Docker Socket và điều khiển Start/Restart/Stop.
- Live Logs theo container với bộ lọc mức độ (`ALL`, `HTTP`, `WARN`, `ERROR`), tìm kiếm từ khóa và xuất file `.log`.
- Phân tích Domain Traffic, kiểm tra sức khỏe API + Swagger iframe + Proxy Request Tester, và trạng thái Cloudflare Tunnel.

---

## 3. Cấu trúc thư mục

```text
devops-portal/
├── docker-compose.yml
├── .env.example
├── backend/
│   ├── Dockerfile
│   ├── migrations/
│   │   ├── 001_init_devops_schema.sql
│   │   ├── 002_create_cicd_tables.sql
│   │   ├── 003_create_trusted_devices_and_otp.sql
│   │   ├── 004_create_game_gate_and_ip_whitelist.sql
│   │   ├── 005_add_multi_roles.sql
│   │   └── 006_create_game_access_requests.sql
│   └── src/
│       ├── index.ts
│       ├── db/
│       ├── middleware/auth.ts
│       ├── routes/ (auth, admin, database, cicd, gameGate, ops)
│       └── services/ (dockerService, healthMonitor, mailService, trafficAnalyzer, tunnelService)
├── frontend/
│   ├── Dockerfile
│   └── src/
│       ├── app/ (admin, api-health, cicd, containers, database, game-access, login, logs, request-access, traffic, tunnel)
│       ├── components/ (AppShell, ErDiagramViewer)
│       ├── lib/ (api, rbac)
│       └── store/useDevOpsStore.ts
└── runner/
    └── cicd_runner.py
```

---

## 4. Cài đặt & Khởi chạy

1. Tạo file `.env` từ mẫu:
   ```bash
   cp .env.example .env
   ```
   Cập nhật đầy đủ `SMTP_USER`, `SMTP_PASS`, `DB_PASSWORD`, `VIDEOCREW_DB_PASSWORD`, `ADMIN_PASS`, `JWT_SECRET`, `RUNNER_SECRET`.

2. Đảm bảo 2 Docker external network đã tồn tại (`oneerp_application` và `didicrew_default`), sau đó build và chạy:
   ```bash
   docker compose up -d --build
   ```

3. *(Tùy chọn cho CI/CD)* Chạy Windows Host Runner:
   ```bash
   python runner/cicd_runner.py
   ```
