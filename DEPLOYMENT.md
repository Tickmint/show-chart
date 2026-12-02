# Hướng Dẫn Cài Đặt, Cấu Hình CI/CD & Tự Động Deploy Lên Cloudflare Pages

Tài liệu này cung cấp toàn bộ quy trình thiết lập từ A đến Z cho dự án **show-chart** (Public Read-Only Viewer) với Cloudflare Pages, Cloudflare D1 Database (bảng `cases` và `case_items`), Cloudflare R2 Storage và GitHub Actions CI/CD.

---

## 📋 Mục Lục

1. [Thiết Lập Cloudflare Pages (Legacy Pages)](#1-thiết-lập-cloudflare-pages-legacy-pages)
2. [Lấy Thông Tin Xác Thực & Cấu Hình D1, R2](#2-lấy-thông-tin-xác-thực--cấu-hình-d1-r2)
   - 2.1. [Lấy Cloudflare Account ID](#21-lấy-cloudflare-account-id)
   - 2.2. [Tạo & Thiết Lập Cloudflare D1 Database](#22-tạo--thiết-lập-cloudflare-d1-database)
   - 2.3. [Tạo API Token Đọc Dữ Liệu (R2 & D1 Read)](#23-tạo-api-token-đọc-dữ-liệu-r2--d1-read)
   - 2.4. [Tạo Token Deploy Cloudflare Pages](#24-tạo-token-deploy-cloudflare-pages)
3. [Cấu Hình GitHub Secrets & File .env](#3-cấu-hình-github-secrets--file-env)
4. [Rate Limiting Theo IP Cho Subdomain *.pages.dev (Tích Hợp Sẵn Trong Code)](#4-rate-limiting-theo-ip-cho-subdomain-pagesdev-tích-hợp-sẵn-trong-code)
   - 4.1. [Cơ Chế Hoạt Động Trong Mã Nguồn](#41-cơ-chế-hoạt-động-trong-mã-nguồn)
   - 4.2. [Tùy Chỉnh Ngưỡng Rate Limit Trên Cloudflare Pages Dashboard](#42-tùy-chỉnh-ngưỡng-rate-limit-trên-cloudflare-pages-dashboard)
   - 4.3. [Cơ Chế Bảo Vệ D1 Database & R2 Storage (D1 & R2 Rate Limiting)](#43-cơ-chế-bảo-vệ-d1-database--r2-storage-d1--r2-rate-limiting)
5. [Cache Tự Động Gói `.json.gz` (Giảm Request & Tiết Kiệm R2 Limit)](#5-cache-tự-động-gói-jsongz-giảm-request--tiết-kiệm-r2-limit)
   - 5.1. [Cơ Chế Cache Tự Động Tích Hợp Sẵn (Không Cần Cài Đặt)](#51-cơ-chế-cache-tự-động-tích-hợp-sẵn-không-cần-cài-đặt)
   - 5.2. [Làm Mới Cache Khi Cập Nhật Dữ Liệu](#52-làm-mới-cache-khi-cập-nhật-dữ-liệu)
6. [Quy Trình Vận Hành & CI/CD](#6-quy-trình-vận-hành--cicd)

---

## 1. Thiết Lập Cloudflare Pages (Legacy Pages)

1. Đăng nhập vào [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. Ở thanh menu bên trái, chọn **Workers & Pages**.
3. Bấm nút **Create application**.
4. Tại màn hình _Create an app_, nhìn xuống dòng chữ nhỏ ở dưới cùng và bấm vào: **`Continue to Pages`** _(Need to use the legacy Pages workflow? Continue to Pages)_.
5. Chọn **Drag and drop your files**.
6. Đặt tên **Create a name for your project:** trùng khớp chính xác với `project-name` trong file `.github/workflows/deploy.yml` (ví dụ: `tickmint`).
7. Kéo thả thư mục `dist` (hoặc upload tạm 1 file `index.html`) để hoàn tất khởi tạo dự án ban đầu.
8. Bấm **Deploy site**.

---

## 2. Lấy Thông Tin Xác Thực & Cấu Hình D1, R2

### 2.1. Lấy Cloudflare Account ID

1. Nhấn vào biểu tượng ảnh đại diện góc trên cùng bên phải sau khi đăng nhập -> bấm **Copy Account ID**.
2. Lưu lại mã này để cấu hình biến `CLOUDFLARE_ACCOUNT_ID` và `VITE_CLOUDFLARE_ACCOUNT_ID`.

---

### 2.2. Tạo & Thiết Lập Cloudflare D1 Database

Ở dự án quản lý đã có tạo D1 Database rồi. Bạn có thể dùng ID ở dự án kia để lấy sang cho dự án này.
Sao chép mã này vào biến `VITE_CLOUDFLARE_D1_DATABASE_ID` trong file `.env`.

---

### 2.3. Tạo API Token Đọc Dữ Liệu (R2 & D1 Read)

1. Nhấp vào ảnh đại diện góc trên cùng bên phải -> chọn **Settings**.
2. Chọn tab **API Credentials** -> **API Tokens** -> bấm **Create Token**.
3. Đặt tên Token: `show-chart-viewer-read` (hoặc tên bạn muốn).
4. Tại mục **Policies**:
   - Nhấn **Start from scratch** (Custom).
   - Chọn: **Start with an Account policy**.
5. Cấu hình quyền (**Permissions**):
   - Thêm dòng 1: **Workers R2 Storage** -> **CHỈ TICK CHỌN `Read`**
   - Bấm **+ Add more**:
   - Thêm dòng 2: **D1** -> **CHỈ TICK CHỌN `Read`**
6. Tại mục **Edit Account policy**: Chọn tài khoản Cloudflare của bạn (hoặc `All accounts`).
7. Tại mục **Token expiration**: Chọn **No expiration**.
8. Bấm **Continue to summary** -> bấm **Create Token**.
9. Sao chép mã API Token và cấu hình vào biến `VITE_CLOUDFLARE_API_TOKEN`.

---

### 2.4. Tạo Token Deploy Cloudflare Pages (Dành Riêng Cho CI/CD)

1. Vào lại mục tạo token.
2. Đặt tên Token: `show-chart-pages-deploy`.
3. Policies: Start with an Account policy -> Permissions: **Cloudflare Pages** -> tick **Edit**.
4. Chọn tài khoản Cloudflare -> Chọn `No expiration` -> **Create Token**.
5. Sao chép mã Token để cấu hình Secret `CLOUDFLARE_PAGE_DEPLOY_API_TOKEN` trên GitHub Actions.

---

## 3. Cấu Hình GitHub Secrets (Tự Động Build & Deploy)

1. Mở repository dự án trên GitHub -> **Settings** -> **Secrets and variables** -> **Actions**.
2. Thêm các Repository Secret sau:

| Secret Name                        | Ý Nghĩa & Giá Trị Cần Điền                   |
| :--------------------------------- | :------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`            | Cloudflare Account ID                        |
| `CLOUDFLARE_PAGE_DEPLOY_API_TOKEN` | API Token quyền Pages Edit (Bước 2.4)        |
| `VITE_CLOUDFLARE_API_TOKEN`        | API Token quyền R2 Read & D1 Read (Bước 2.3) |
| `VITE_CLOUDFLARE_R2_BUCKET_NAME`   | Tên bucket R2, mặc định `tickmint-case-data` |
| `VITE_CLOUDFLARE_D1_DATABASE_ID`   | Database ID của Cloudflare D1 (Bước 2.2)     |

---

## 4. Rate Limiting Theo IP Cho Subdomain *.pages.dev

Hệ thống bảo vệ toàn bộ API proxy (`/api/cloudflare/*` - nơi truy vấn D1 Database và đọc nến từ R2 Storage) bằng thuật toán Rate Limiting theo địa chỉ IP.
Bạn có thể thay đổi số lượng request tối đa hoặc thời gian giới hạn mà không cần sửa code, trực tiếp tại màn hình **`Workers & Pages > tickmint > Settings`**:

1. Vào **Workers & Pages** ➔ chọn dự án **`tickmint`** ➔ chọn tab **`Settings`**.
2. Tìm đến mục **`Variables and secrets`** ➔ bấm nút **`+ Add`** (hoặc nhấn nút Edit nếu đã có).
3. Thêm các biến môi trường tùy chỉnh:

| Tên Biến Môi Trường (Variable Name) | Kiểu (Type) | Giá Trị Mặc Định | Mô Tả Ý Nghĩa                                                             |
| :---------------------------------- | :---------- | :--------------- | :------------------------------------------------------------------------ |
| `RATE_LIMIT_MAX_REQUESTS`           | Plaintext   | `20`             | Số lượng request tối đa cho phép từ 1 địa chỉ IP trong 1 khung thời gian. |
| `RATE_LIMIT_WINDOW_SECONDS`         | Plaintext   | `60`             | Độ dài khung thời gian tính bằng giây (ví dụ: `60` cho 1 phút).           |

4. Bấm **Save and deploy** (hoặc lưu lại). Ở lượt deploy tiếp theo hoặc request kế tiếp, Pages Functions sẽ tự động áp dụng thông số mới.

---

### 4.3. Cơ Chế Bảo Vệ D1 Database & R2 Storage (D1 & R2 Rate Limiting)

Nhiều người dùng băn khoăn: _Hạn ngạch 20 request/phút có áp dụng cho R2 và D1 không? Có phải vào web thành công xong thì R2 và D1 vào không giới hạn?_

👉 **Cơ chế thực tế**:

1. **Bảo vệ toàn diện D1 và R2**:
   - Toàn bộ thao tác truy vấn D1 (`POST /api/cloudflare/.../d1/database/.../query`) và đọc dữ liệu nến từ R2 (`GET /api/cloudflare/.../r2/buckets/.../objects/...`) **đều bắt buộc đi qua Pages Functions** (`/api/cloudflare/*`).
   - Do đó, **Rate Limit 20 request/phút áp dụng trực tiếp lên mọi lượt gọi vào D1 và R2**.
2. **Không có chuyện "vào web xong thì R2/D1 không giới hạn"**:
   - Dù người dùng đã tải trang web xong, mỗi lần ứng dụng lấy danh sách case từ D1 hoặc tải file nến `.json.gz` từ R2, request đó **đều bị tính vào hạn ngạch 20 request/phút của IP đó**. Nếu vượt quá 20 request, các lượt gọi D1/R2 tiếp theo sẽ lập tức bị chặn với mã `429 Too Many Requests`.
3. **Tối ưu trải nghiệm xem Chart**:
   - Khi xem một kịch bản nến, ứng dụng chỉ tốn 1 request D1 (lấy metadata) + 1 request R2 (tải file nến nén `.json.gz`).
   - Việc chuyển đổi giữa các khung thời gian (`D1`, `H4`, `H1`, `M15`, `M5`, `M2`) được tính toán 100% tại Client (trình duyệt) trên dữ liệu đã tải trong RAM, **hoàn toàn không gửi thêm request nào về D1 hay R2**.
   - Do đó, hạn mức 20 request/phút cho phép một người dùng xem và chuyển đổi tới **10 case khác nhau trong 1 phút** mà không hề bị nghẽn!
4. **Chống gọi API thuần (Scraper / Postman / cURL)**:
   - Vì API proxy `/api/cloudflare/*` là đường dẫn duy nhất để truy cập dữ liệu, bất kỳ ai cố tình gửi request thuần từ bên ngoài (không qua web) cũng đều bị chặn chặt chẽ ở ngưỡng 20 request/phút/IP.

---

## 5. Cache Tự Động Gói `.json.gz` (Giảm Request & Tiết Kiệm R2 Limit)

### 5.1. Cơ Chế Cache Tự Động Tích Hợp Sẵn (Không Cần Cài Đặt)

Hệ thống đã tích hợp sẵn cơ chế cache tự động cho các gói dữ liệu `.json.gz` ngay trong mã nguồn — **không cần cấu hình hay cài đặt thêm bất kỳ gì**:

1. **Cache phía trình duyệt (`src/utils/cloudCaseService.ts`):**
   - Trong `fetchR2ChartData`, gói `.json.gz` sau khi tải lần đầu được lưu vào bộ nhớ RAM (`memoryChartCache`) và **Browser Cache API** (`tickmint-r2-chart-cache-v1`) trong **24 giờ**.
   - Khi người dùng bấm F5, mở lại link hoặc chuyển qua lại giữa các case, dữ liệu được đọc thẳng từ máy người dùng — **0 request lên server và 0 request vào R2**, hoạt động trực tiếp trên `*.pages.dev`.
2. **Header `Cache-Control` tại Proxy (`functions/api/cloudflare/[[path]].ts`):**
   - Mọi request đọc R2 (`GET`) thành công đều tự động trả về header `Cache-Control: public, max-age=86400` (24 giờ) để trình duyệt tái sử dụng response từ disk cache.

---

### 5.2. Làm Mới Cache Khi Cập Nhật Dữ Liệu

Khi cần cập nhật nội dung một file chart đã phát hành:

- **Khuyên dùng — Đổi tên file theo phiên bản:** Upload file mới (ví dụ `cases-data/AUD_USD_case_05_v2.json.gz` hoặc dùng UUID mới) và cập nhật cột `r2_key` trong bảng `case_items` của D1. Do `r2_key` thay đổi, trình duyệt sẽ tự động tải bản mới ngay lập tức mà không dính cache 24 giờ của bản cũ.

---

## 6. Quy Trình Vận Hành & CI/CD

Dự án đã được tự động hóa hoàn toàn với GitHub Actions:

1. **Pull Request (PR Check)**:
   - Khi có PR mở vào nhánh `main`, workflow `.github/workflows/pr-check.yml` sẽ tự động chạy toàn bộ quy trình kiểm thử `npm run verify` (typecheck, lint, rules verify, unit tests, build).
2. **Tự Động Build & Deploy (Production)**:
   - Khi PR được merge vào nhánh `main`, workflow `.github/workflows/deploy.yml` sẽ tự động build và xuất bản bản mới lên Cloudflare Pages thông qua `wrangler-action`.
3. **Tự Động Xóa Nhánh Đã Merge**:
   - Workflow `.github/workflows/delete-merged-branch.yml` sẽ tự động dọn dẹp nhánh tính năng sau khi PR đã merge thành công vào `main`.
