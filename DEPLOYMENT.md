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
4. [Cơ Chế Điều Hướng & Đa Kịch Bản (Multi-Scenario)](#4-cơ-chế-điều-hướng--đa-kịch-bản-multi-scenario)
5. [Quy Trình Vận Hành & CI/CD](#5-quy-trình-vận-hành--cicd)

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
9. Sao chép mã API Token và cấu hình vào các biến:
   - `VITE_CLOUDFLARE_R2_API_TOKEN`
   - `VITE_CLOUDFLARE_D1_API_TOKEN`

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

| Secret Name                        | Ý Nghĩa & Giá Trị Cần Điền                          |
| :--------------------------------- | :-------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`            | Cloudflare Account ID                               |
| `CLOUDFLARE_PAGE_DEPLOY_API_TOKEN` | API Token quyền Pages Edit (Bước 2.4)               |
| `VITE_CLOUDFLARE_R2_API_TOKEN`     | API Token quyền R2 Read (Bước 2.3)                  |
| `VITE_CLOUDFLARE_R2_BUCKET_NAME`   | Tên bucket R2, mặc định `tickmint-case-data`        |
| `VITE_CLOUDFLARE_D1_DATABASE_ID`   | Database ID của Cloudflare D1 (Bước 2.2)            |
| `VITE_CLOUDFLARE_D1_API_TOKEN`     | API Token quyền D1 Read (dùng chung token Bước 2.3) |
