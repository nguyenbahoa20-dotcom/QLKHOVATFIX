# Bàn giao công việc cho AI

Tệp này là mẫu ghi chú chung để người dùng, Gemini và ChatGPT nhìn cùng yêu cầu. Nó không tự gửi tin nhắn giữa các AI; người dùng cập nhật nội dung và cung cấp PR/link cần xem.

## Trạng thái
REVIEW_REQUESTED

## Cập nhật công việc 2026-10-04
- Việc cần làm hiện tại: Thêm luồng nhập ảnh chụp tồn kho từ Excel, có xem trước, xác nhận và xử lý mã SKU trùng.
- Thay đổi: thêm parser cho bảng tồn kho hai hàng tiêu đề; thêm modal xem trước; thêm API nhập hàng loạt có xác thực Admin và giao dịch SQLite; ghi hướng dẫn dùng trong README.
- Giới hạn dữ liệu: file Excel tồn cuối kỳ không có lịch sử hóa đơn. Import đặt tồn chốt kỳ làm số dư hàng hóa hiện tại (totalInbound bằng số tồn, totalOutbound bằng 0); không tạo invoice. Chạy resync hóa đơn sau này sẽ tính lại tồn theo dữ liệu hóa đơn.
- Kiểm tra: `npm run lint` thành công tại thư mục chạy cũ. `npm run build` bị sandbox chặn esbuild đọc thư mục cha khi nạp `vite.config.ts`; chưa xác nhận được bản build. Thử gọi parser với file Excel thật bị Node dừng trước khi chạy mã do `uv_os_get_passwd returned ENOMEM`. Không có test tự động trong package.json.
- Git: thư mục làm việc là snapshot không có `.git`; các cập nhật được đồng bộ qua GitHub API lên PR #3 đang mở, không merge tự động.

### Đổi tên bộ chạy Windows và cấu hình Gmail (2026-10-04)
- Đổi launcher sang `TaxVaultPro.vbs` và `TaxVaultPro.ps1`; BAT gọi launcher mới. Workflow đóng gói thư mục `TaxVault Pro` và artifact `TaxVault-Pro-Windows-Portable`.
- Gmail hiện là một cấu hình dùng chung. Có thể thay Gmail bằng cách nhập email/App Password mới và lưu; nút **Xóa cấu hình** xóa thông tin đã lưu khỏi ứng dụng. App Password cần được thu hồi riêng trong tài khoản Google.
- Đã đồng bộ launcher và thư mục chạy vào các bản phát hành cục bộ. ZIP khách `TaxVault Pro.zip` kèm Node.js và node_modules, bọc trong thư mục `TaxVault Pro`; ZIP portable `TaxVault Pro Portable.zip` không kèm node_modules. Cả hai không có DB, `.env`, cache hay log.
- `npm run lint` thành công trong thư mục chạy sau khi đổi tên. Commit đã đẩy lên nhánh PR `deploy/render-persistent-auth`; GitHub Actions CI đang chạy, cần xem trạng thái cuối trước khi yêu cầu review.

### Sửa lỗi xác nhận nhập Excel
- Lỗi người dùng chụp: endpoint nhập hàng loạt trả HTML (giao diện cũ đang chạy máy chủ không có route mới).
- Cách xử lý: client phát hiện phản hồi không phải JSON thì dùng endpoint lưu mặt hàng cũ theo lô 12; sau lỗi sẽ tải lại tồn kho để phần xem trước phản ánh các dòng đã kịp lưu. Cần kiểm tra lại trong ứng dụng đang chạy; không ghi thử vào cơ sở dữ liệu của người dùng.
- Kiểm tra mới nhất: `npm run lint` thành công tại thư mục chạy cũ. Không thể gọi parser độc lập hoặc build giao diện trong sandbox do lỗi môi trường Node/esbuild đã nêu.

### Bổ sung địa chỉ đối tác trên hóa đơn
- Thêm ô địa chỉ người mua cho hóa đơn xuất kho (và địa chỉ người bán cho hóa đơn nhập), lưu vào SQLite với migration tự thêm cột cho DB cũ; backup/restore và báo cáo Excel cũng giữ địa chỉ.
- XML/PDF được đọc địa chỉ người mua khi có trường phù hợp. Cần khởi động lại máy chủ để migration và lưu trường mới có hiệu lực.
- Kiểm tra: `npm run lint` thành công tại thư mục chạy cũ. Chưa chạy lại build; lần build trước bị sandbox chặn esbuild đọc thư mục cha.

## Yêu cầu
- Việc cần làm: Phát hành gói Windows tự chạy, có Node.js portable, tự cài thư viện lần đầu và khởi động bằng VBS.
- Tiêu chí hoàn thành: Không cần cài Node.js hệ thống; VBS đợi máy chủ sẵn sàng trước khi mở trình duyệt; ZIP không chứa dữ liệu kho, tệp `.env`, `node_modules` hay cache cài đặt.
- Giới hạn hoặc điều cần giữ nguyên: Không đưa bí mật hoặc dữ liệu thật lên GitHub hay ZIP; cần Internet lần đầu để tải thư viện ứng dụng nếu chưa được cài sẵn.

## Tham chiếu
- Branch: `deploy/render-persistent-auth`
- Pull Request: https://github.com/nguyenbahoa20-dotcom/QLKHOVATFIX/pull/3
- Tệp hoặc màn hình liên quan: `TaxVaultPro.vbs`, `chay_phan_mem.bat`, `start_servers.bat`, `package-lock.json`, `README.md`

## Kết quả thực hiện
- Tóm tắt thay đổi: Đồng bộ lại màn hình đăng nhập/tạo Admin và quản lý User; thêm bảng user và `invoice_items` nếu DB cũ thiếu; cải thiện nhận diện bên mua khi nhập hóa đơn, kiểm tra trùng và lỗi PDF/XML; bỏ số hóa đơn tự sinh. Thêm Node.js portable v24.21.0 vào gói Windows; VBS dùng launcher PowerShell, chờ server sẵn sàng và chỉ mở một cửa sổ trình duyệt; thêm BOM UTF-8 để Windows PowerShell đọc đúng dấu tiếng Việt; BAT hiện lỗi khởi động; GitHub Actions có workflow tạo ZIP portable.
- Tệp đã sửa: `src/App.tsx`, `src/types.ts`, `src/db/sqliteServer.ts`, `src/utils/api.ts`, `src/utils/pdfParser.ts`, `src/utils/xmlParser.ts`, các màn hình công ty/kho/hóa đơn/Gmail, `src/components/AuthGate.tsx`, `src/components/UserManagementModal.tsx`, `src/vite-env.d.ts`, `TaxVaultPro.ps1`, `TaxVaultPro.vbs`, `chay_phan_mem.bat`, `.gitignore`, `README.md`, `AI_HANDOFF.md`, `.github/workflows/package-windows.yml`; thêm `package-lock.json`.
- Kiểm tra đã chạy và kết quả: Node portable trả phiên bản v24.21.0; Windows PowerShell phân tích launcher có BOM UTF-8 thành công; `npm run lint` thành công với dependency đã có. GitHub Actions CI #39 thành công, gồm TypeScript và build qua bun.lock. `npm ci` cục bộ bị mạng npm ngắt giữa chừng; `npm run build` cục bộ bị sandbox chặn esbuild đọc thư mục cha. Gói ZIP portable đã tạo và kiểm tra không chứa DB, `.env` hoặc `node_modules`; workflow tạo ZIP trên GitHub chưa được chạy thủ công. Chưa chạy đầy đủ máy chủ/VBS trong sandbox này vì Node báo lỗi hệ thống `uv_os_get_passwd` (cả Node đi kèm hệ thống và Node portable); cần xác nhận trên máy Windows sạch. Không có test tự động trong package.json.

## Việc tiếp theo
- Người/AI nhận việc: Người dùng xem thay đổi trên Pull Request rồi chấp nhận hoặc yêu cầu sửa.
- Câu hỏi còn mở: Chạy thử workflow tạo ZIP và VBS trên máy Windows sạch. AI Studio chưa được đồng bộ qua giao diện của nó trong phiên này.

## Quy ước cập nhật
- Khi bắt đầu, chuyển trạng thái sang `IN_PROGRESS` và điền yêu cầu cụ thể.
- Khi đã tạo PR và ghi kết quả kiểm tra, chuyển sang `REVIEW_REQUESTED`.
- Người dùng quyết định chấp nhận, yêu cầu sửa, hay đóng công việc.
- Không ghi bí mật, API key, mật khẩu, token hay dữ liệu thật của khách hàng vào tệp này.

### Đóng gói thành ứng dụng desktop độc lập (2026-12-15)
- Yêu cầu: Hoàn thiện TaxVault Pro thành ứng dụng desktop Windows chạy độc lập, không cần cài Node.js/Python/SQLite.
- Triển khai: thêm Electron main process khởi động Express nội bộ trên loopback/cổng ngẫu nhiên, hiển thị trong cửa sổ riêng, dùng context isolation/sandbox, khóa một phiên, lưu DB theo userData (installer) hoặc `TaxVault Pro Data` (portable), và tự sao chép DB cũ nếu tìm thấy cạnh app.
- Máy chủ desktop chỉ bỏ xác thực Basic dành cho hosting; các request ghi phải có Origin và Host đúng loopback+cổng động của máy chủ. Server chỉ bind `127.0.0.1` trong desktop mode.
- Thêm Electron/electron-builder, cấu hình tạo NSIS installer và portable EXE; CI kiểm tra Linux và đóng gói Windows, artifact `TaxVault-Pro-Windows-Desktop`; Render dùng npm lockfile. README phân biệt app desktop với launcher mã nguồn cũ.
- Đã chạy: `npm ci --no-audit --no-fund`, `npm run lint`, `npm run build`, `npm run desktop:dist` thành công. Tạo được `TaxVault-Pro-Setup-1.0.0-x64.exe` và `TaxVault-Pro-Portable-1.0.0-x64.exe` tại `release/` trong môi trường build hiện tại.
- Giới hạn xác minh: chưa chạy app trên máy Windows sạch hoặc kiểm tra lần khởi động thực tế trong phiên này. File EXE chưa ký chứng thư nhà phát hành, nên SmartScreen có thể cảnh báo. Cần chờ GitHub Actions trên PR #3 để xác nhận đóng gói Windows từ CI; không merge PR tự động.
- Branch/PR: `deploy/render-persistent-auth`, https://github.com/nguyenbahoa20-dotcom/QLKHOVATFIX/pull/3.


### Sửa lỗi installer thiếu module Vite (2026-12-15)
- Ảnh người dùng: sau cài đặt, Electron báo `Cannot find module 'vite'`, require stack trỏ tới `resources/app.asar/dist/server.cjs`.
- Nguyên nhân xác nhận: server có import Vite ở top-level dù chế độ desktop production không cần Vite. Gói app.asar không chứa `node_modules/vite`, nên Electron dừng trước khi mở cửa sổ.
- Sửa: chỉ tải Vite động trong nhánh development; bỏ Vite trùng khỏi dependencies production để app production không require thư viện dev. Tăng phiên bản phát hành lên 1.0.1 và sửa tên gói trong README.
- Kiểm tra: `npm run lint` và `npm run build` thành công; module production được require thành công và endpoint `/healthz` trả HTTP 200 trên cổng ngẫu nhiên. `npm run desktop:dist` tạo installer 1.0.1 (158,028,183 bytes) và portable EXE (136,011,702 bytes). Gói app.asar không có module Vite và server không có require Vite ở top-level.
- Đã đồng bộ commit `7b4103d` lên PR #3; GitHub Actions run #46 thành công ở cả Linux và Windows, artifact 1.0.1 đã sẵn sàng tải đến 29/12/2026. Người dùng cần cài bản 1.0.1 mới để thay bản 1.0.0 gặp lỗi; cài đè không xóa DB hiện có.



### Đồng bộ biểu tượng và tạo gói thư mục khách hàng (2026-12-15)
- Nâng phiên bản phát hành lên 1.0.2.
- Tạo biểu tượng khiên xanh ngọc trên nền xanh đậm, cùng màu và hình trong Navbar/AuthGate; dùng SVG làm favicon và logo UI, ICO multi-size làm icon EXE, cửa sổ/taskbar, shortcut, installer và uninstaller. Icon được trích từ EXE app và Setup để đối chiếu; cả hai hiển thị cùng biểu tượng.
- Thêm quy trình tạo thư mục `release/TaxVault Pro v<version>` cùng ZIP `TaxVault-Pro-v<version>-Windows.zip`, kèm installer, portable, icon, hướng dẫn, `PHIEN_BAN.txt`, danh sách lỗi đã sửa và SHA-256. Workflow CI tải artifact thư mục phiên bản; không gói DB, `.env` hoặc log.
- Ghi chú phát hành 1.0.2: sửa lỗi thiếu module Vite từ 1.0.0 (kế thừa bản sửa 1.0.1), đồng bộ icon và đóng gói theo phiên bản.
- Kiểm tra: `npm run lint`, `npm run build`, `npm run desktop:dist` thành công; server production trả `/taxvault-pro.svg` HTTP 200; manifest SHA-256 đúng; ZIP có đủ 8 file và không có DB, `.env` hay log. Windows EXE chưa có publisher signature.
- Gói cục bộ: `release/TaxVault Pro v1.0.2` và `release/TaxVault-Pro-v1.0.2-Windows.zip`. Đã đồng bộ commit `2ecc8b2` lên PR #3; GitHub Actions run #48 thành công, artifact có hạn đến 29/12/2026.


### Sửa lỗi đồng bộ Excel và chặn hóa đơn Gmail giả (2026-12-15)
- Nâng phiên bản lên 1.0.3.
- Đồng bộ kho giữ lại số dư Excel và các SKU không có hóa đơn; hóa đơn cũ hơn ngày chốt Excel không bị cộng trùng.
- Phát hiện nút quét Gmail gọi API tạo hóa đơn mẫu ngẫu nhiên và ghi log SUCCESS dù không kết nối hộp thư. Đã gỡ thao tác mô phỏng, API trả lỗi 501 có giải thích, giao diện hiển thị lỗi thay vì báo thành công.
- Giới hạn còn lại: IMAP Gmail và đọc attachment chưa được triển khai; chưa tuyên bố tính năng quét Gmail đã hoàn thiện. Tải XML/PDF trực tiếp vẫn dùng được.

### Đồng bộ tồn kho Excel và kết nối Gmail IMAP thật (2026-12-17)
- Nâng phiên bản lên 1.0.4.
- Đồng bộ tồn kho giữ dữ liệu Excel và SKU chưa có hóa đơn; lưu mốc tồn gốc ổn định, chỉ tái tính hóa đơn sau mốc để tránh xóa hoặc cộng trùng.
- Thêm IMAPFlow/MailParser và parser XML chạy trong Node; quét Gmail All Mail có attachment, đọc XML, phân loại theo MST công ty đang chọn, chống trùng theo hóa đơn và thông báo thư/lỗi.
- Gỡ hóa đơn mô phỏng; XML không hợp lệ hoặc thiếu dòng hàng không tự tạo số liệu. Tệp PDF được ghi rõ là cần nhập thủ công.
- Ghi rõ trạng thái quét XML không phải xác minh pháp lý CQT.
- Thêm hướng dẫn cấu hình Gmail vào gói phát hành.

