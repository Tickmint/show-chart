# Hướng Dẫn Cài Đặt, Cấu Hình CI/CD & Tự Động Deploy Lên Cloudflare Pages

Tài liệu này cung cấp toàn bộ quy trình thiết lập từ A đến Z cho dự án **show-chart** (Public Viewer) với Cloudflare Pages và GitHub Actions, kèm theo hướng dẫn để bạn **tự thao tác cho các lần sau**.

---

## 📋 Mục Lục

1. [Thiết Lập Cloudflare Pages (Legacy Pages)](#1-thiết-lập-cloudflare-pages-legacy-pages)
2. [Lấy Thông Tin Xác Thực Cloudflare](#2-lấy-thông-tin-xác-thực-cloudflare)
3. [Cấu Hình GitHub Secrets](#3-cấu-hình-github-secrets)
4. [Gắn Custom Domain (Tùy Chọn)](#4-gắn-custom-domain-tùy-chọn)
5. [Quy Trình Vận Hành Tự Động Deploy](#5-quy-trình-vận-hành-tự-động-deploy)

---

## 1. Thiết Lập Cloudflare Pages (Legacy Pages)

1. Đăng nhập vào [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. Ở thanh menu bên trái, chọn **Workers & Pages**.
3. Bấm nút **Create application**.
4. Tại màn hình _Create an app_, nhìn xuống dòng chữ nhỏ ở dưới cùng và bấm vào: **`Continue to Pages`** _(Need to use the legacy Pages workflow? Continue to Pages)_.
5. Chọn **Drag and drop your files**.
6. Đặt tên **Create a name for your project:** là tên này trùng khớp chính xác với `project-name` trong file `.github/workflows/deploy.yml`.
7. Kéo thả thư mục `dist` (hoặc upload tạm 1 file `index.html`) để hoàn tất khởi tạo dự án ban đầu.
8. Bấm **Deploy site**.

---

## 2. Lấy Thông Tin Xác Thực Cloudflare

### 2.1. Lấy Cloudflare Account ID

1. Nhấn vào biểu tượng icon người dùng (ảnh đại diện góc trên cùng bên phải) sau khi đăng nhập -> nhấn nút **Copy Account ID**.
2. Lưu lại mã này để cấu hình biến `CLOUDFLARE_ACCOUNT_ID`.

---

### 2.2. Tạo Token Đọc Dữ Liệu Case R2

> Đây là token mà Viewer dùng để tải dữ liệu case. **CHỈ CẤP QUYỀN READ**, tuyệt đối **KHÔNG** chọn `Edit` để bảo vệ dữ liệu R2 an toàn 100%.

1. Nhấp vào ảnh đại diện góc trên cùng bên phải -> chọn **Settings**.
2. Chọn tab **API Credentials** -> **API Tokens** -> bấm nút **Create Token**.
3. Đặt tên Token: `show-chart-r2-read` (hoặc tên gợi nhớ).
4. Tại mục **Policies**:
   - Nhấn vào dòng **Start from scratch** (có nhãn **Custom** bên cạnh).
   - Trong menu popup xổ xuống, chọn: **Start with an Account policy**.
5. Cấu hình quyền (**Permissions**):
   - Chọn quyền: **Workers R2 Storage** -> **CHỈ TICK CHỌN `Read`** (⚠️ **Tuyệt đối KHÔNG tick `Edit`**).
6. Tại mục **Edit Account policy**: Chọn tài khoản Cloudflare của bạn (hoặc `All accounts`).
7. Tại mục **Token expiration**: Chọn **No expiration** (hoặc thời hạn tùy nhu cầu).
8. Bấm **Continue to summary** -> bấm **Create Token**.
9. **Sao chép mã API Token ngay lập tức** và dán vào biến `VITE_CLOUDFLARE_R2_API_TOKEN` trong file `.env` trên máy tính của bạn (và GitHub Secrets nếu cần).

---

### 2.3. Tạo Token Deploy Cloudflare Pages (Dành Riêng Cho GitHub Actions CI/CD)

1. Vào lại mục tạo token bên trên.
2. Đặt tên Token: `show-chart-pages-deploy` (hoặc tên dễ nhớ).
3. Tại mục **Policies**:
   - Nhấn vào dòng **Start from scratch** (Custom).
   - Menu xổ xuống chọn: **Start with an Account policy**.
4. Cấu hình quyền (**Permissions**):
   - Chọn quyền: **Cloudflare Pages** -> tick chọn **Edit** (bắt buộc quyền `Edit` để wrangler có thể tải bản build mới lên hosting Pages).
5. Chọn tài khoản Cloudflare của bạn -> Chọn thời hạn `No expiration` -> **Continue to summary** -> **Create Token**.
6. Sao chép mã Token để cấu hình Secret `CLOUDFLARE_PAGE_DEPLOY_API_TOKEN` trên GitHub ở Bước 3.

---

## 3. Cấu Hình GitHub Secrets & File .env Khi Chạy Trên Máy Tính

### 3.1. Cấu Hình GitHub Secrets (Để deploy tự động trên hosting)

1. Mở repository dự án của bạn trên GitHub.
2. Chọn tab **Settings** -> Ở cột bên trái, mở **Secrets and variables** -> Chọn **Actions**.
3. Bấm **New repository secret** để thêm các biến sau:

| Secret Name                        | Giá Trị Cần Điền                                                       |
| :--------------------------------- | :--------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`            | Dán Account ID đã lấy ở Bước 2.1                                       |
| `CLOUDFLARE_PAGE_DEPLOY_API_TOKEN` | Dán API Token Deploy đã lấy                                            |
| `VITE_CLOUDFLARE_R2_API_TOKEN`     | Dán API Token R2 đã lấy                                                |
| `VITE_CLOUDFLARE_R2_BUCKET_NAME`   | Tên bucket R2, mặc định là `tickmint-case-data`, có tên khác phải điền |
