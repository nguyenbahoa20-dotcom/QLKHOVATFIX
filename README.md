# TaxVault Pro — Quản lý kho và hóa đơn VAT

Ứng dụng gồm giao diện React, máy chủ Express và cơ sở dữ liệu SQLite. Không thể triển khai dưới dạng trang GitHub Pages tĩnh.

## Ứng dụng desktop Windows

TaxVault Pro mở trong cửa sổ riêng, tự khởi động máy chủ dữ liệu nội bộ và không mở Chrome/Edge. Gói phát hành kèm toàn bộ runtime; máy nhận không cần cài Node.js, Python hay SQLite.

1. Tải artifact **TaxVault-Pro-Windows-Desktop** từ lần chạy GitHub Actions thành công.
2. Chạy `TaxVault-Pro-Setup-1.0.4-x64.exe` để cài TaxVault Pro và tạo shortcut. Hoặc chạy `TaxVault-Pro-Portable-1.0.4-x64.exe` nếu không muốn cài đặt.
3. Mở TaxVault Pro; lần đầu, tạo tài khoản Admin. Admin có thể tạo tài khoản Admin hoặc User trong nút **Tài khoản**.

Ở bản cài đặt, cơ sở dữ liệu nằm trong thư mục dữ liệu ứng dụng của tài khoản Windows hiện tại. Bản portable lưu dữ liệu cạnh file chạy trong `TaxVault Pro Data`. Menu **Tệp → Mở thư mục dữ liệu** mở đúng vị trí này. Gỡ cài đặt không xóa dữ liệu cá nhân.

Khi chuyển từ bản chạy cũ, nếu `vat_database.db` nằm cạnh file chạy mới, ứng dụng sẽ tự sao chép cơ sở dữ liệu vào vị trí dữ liệu desktop trong lần mở đầu. Nếu dữ liệu ở nơi khác, hãy tạo bản sao lưu trong ứng dụng cũ trước khi chuyển.

Ứng dụng chạy cục bộ không cần Internet; Gmail và các tính năng AI trực tuyến cần kết nối Internet. Vì gói Windows hiện chưa ký bằng chứng thư nhà phát hành, Windows SmartScreen có thể hiện cảnh báo khi chạy file tải về.

### Chạy bản mã nguồn cũ

`TaxVaultPro.vbs` và `chay_phan_mem.bat` vẫn được giữ để chạy bản nguồn phục vụ bảo trì. Khách hàng nên dùng installer hoặc bản portable ở trên.

### Cấu hình Gmail

Ứng dụng hiện lưu một tài khoản Gmail dùng chung cho phần mềm. Để đổi sang Gmail của công ty khác, nhập địa chỉ và App Password mới rồi chọn **Lưu Cấu Hình**; cấu hình trước đó sẽ bị thay thế. Chọn **Xóa cấu hình** để xóa thông tin Gmail khỏi ứng dụng. Để thu hồi App Password ở phía Google, xóa riêng mật khẩu ứng dụng trong phần bảo mật của tài khoản Google.

Để quét thư, điền mã số thuế đúng trong cấu hình công ty, lưu Gmail/App Password, chọn công ty cần đối chiếu rồi bấm **Quét Hóa Đơn Mới Từ Gmail**. Ứng dụng đọc XML đính kèm trong Gmail All Mail (hoặc INBOX của IMAP khác), kể cả thư đã đọc; kiểm tra mã số thuế bên mua/bán và bỏ hóa đơn trùng. PDF phải tải lên thủ công. Kết quả đọc XML chưa xác minh trạng thái pháp lý trên CQT; hãy tra cứu trước khi hạch toán.

Nếu cần chạy bản mã nguồn để bảo trì, `chay_phan_mem.bat` hiển thị lỗi khởi động trong cửa sổ dòng lệnh. Đây không phải cách cài đặt dành cho khách hàng.

### Chia sẻ ứng dụng

Gửi nguyên thư mục phiên bản `TaxVault Pro v1.0.4` cho máy Windows khác. Thư mục có installer, bản portable, hướng dẫn cài đặt, phiên bản, ghi chú lỗi đã sửa và SHA-256 để kiểm tra file. Hai gói đã kèm runtime và thư viện, không cần Internet để cài hoặc mở ứng dụng. Dữ liệu được lưu riêng trên từng máy và không đồng bộ khi chép ứng dụng. Không gửi file cơ sở dữ liệu nếu không chủ ý chuyển dữ liệu kho.

### Gói desktop từ GitHub

Mỗi Pull Request và lần cập nhật `main` chạy kiểm tra và đóng gói Windows. Tải artifact **TaxVault-Pro-Windows-Desktop** từ run thành công để lấy thư mục phiên bản đầy đủ. Bản 1.0.4 đồng bộ biểu tượng ứng dụng từ giao diện đến cửa sổ, taskbar, installer và shortcut; thư mục phát hành không có cơ sở dữ liệu hoặc tệp `.env`.

Tài khoản User có thể xem và nhập dữ liệu nhưng không thể xóa hóa đơn/lịch sử, xóa hàng khỏi kho, làm sạch dữ liệu hoặc phục hồi bản sao lưu. Các thao tác này dành cho Admin. Sau khi máy chủ khởi động lại, người dùng cần đăng nhập lại. Không đưa máy chủ phát triển ra Internet.

### Nhập tồn kho từ Excel

Trong tab **Kho VAT**, chọn **Nhập từ Excel**, chọn bảng tính có các cột **Mã hàng**, **Tên hàng**, **ĐVT** và nhóm **Cuối kỳ** gồm **Số lượng** và **Giá trị**. Ứng dụng đọc file tại máy, hiển thị phần xem trước, số dòng hợp lệ, dòng bị bỏ qua và mã hàng đã có trước khi ghi dữ liệu. Chỉ Admin mới có nút nhập.

Mã hàng trùng được bỏ qua theo mặc định. Có thể chọn cập nhật theo file; khi cập nhật, tên hàng, đơn vị, tồn và giá vốn được thay, còn danh mục và ngưỡng cảnh báo được giữ lại. Dữ liệu Excel là ảnh chụp tồn cuối kỳ, không chứa chi tiết hóa đơn: khi nhập, tồn cuối kỳ được lưu làm số dư ban đầu (tổng nhập bằng số tồn, tổng xuất bằng 0), không tạo lịch sử hóa đơn. Nếu sau đó chạy đồng bộ tồn từ lịch sử hóa đơn, số tồn có thể được tính lại theo các hóa đơn đã lưu.

Khi lập hóa đơn xuất kho, có thể nhập địa chỉ người mua trong mục **Địa Chỉ Người Mua**. Địa chỉ được lưu cùng hóa đơn và có trong các báo cáo Excel; nếu XML/PDF có địa chỉ người mua, ứng dụng sẽ thử điền tự động để người dùng kiểm tra.

## Triển khai trực tuyến bằng Render

Tệp `render.yaml` cấu hình máy chủ Node cài thư viện theo `package-lock.json`, có ổ lưu trữ bền vững cho SQLite và tự cập nhật khi nhánh `main` đổi.

1. Đưa các thay đổi triển khai vào `main` sau khi xem và chấp nhận Pull Request.
2. Tạo tài khoản Render, chọn **New → Blueprint**, rồi kết nối repository GitHub `nguyenbahoa20-dotcom/QLKHOVATFIX`.
3. Khi Render hỏi giá trị bí mật, nhập tên đăng nhập và mật khẩu riêng. Mật khẩu phải có ít nhất 16 ký tự. Không ghi các giá trị này vào GitHub.
4. Xác nhận cấu hình và chi phí trong Render để tạo dịch vụ. Khi hoàn tất, Render cấp link dạng `https://<tên-dịch-vụ>.onrender.com`.
5. Mở link, hoàn tất lớp xác thực máy chủ nếu trình duyệt yêu cầu, sau đó tạo tài khoản Admin lần đầu hoặc đăng nhập bằng tài khoản đã tạo. Admin có thể tạo tài khoản User trong ứng dụng.

Blueprint dùng gói máy chủ trả phí nhỏ nhất và ổ lưu trữ 1 GB để giữ dữ liệu sau khi khởi động lại. Giá có thể thay đổi; hãy xác nhận số tiền ở trang Render trước khi tạo dịch vụ. Có thể thêm `GEMINI_API_KEY` trong trang quản lý dịch vụ nếu muốn dùng phân tích Gemini; ứng dụng vẫn mở được khi chưa có khóa này.

## Kiểm tra

- `npm run lint` kiểm tra TypeScript.
- `npm run build` dựng giao diện và máy chủ.
- GitHub Actions chạy hai bước này cho Pull Request và thay đổi trên `main`.




