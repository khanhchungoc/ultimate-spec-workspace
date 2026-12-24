# Ultimate Spec Explorer

**Ngôn ngữ:** [English](README.md) · Tiếng Việt

**Được tạo bởi một BA, dành cho BA (và tất cả những người khác).**

Đọc, xem xét và chỉnh sửa đặc tả của bạn như một tài liệu thực sự, với trợ lý AI ngay bên cạnh. Các tệp của bạn vẫn là Markdown thuần, nên các công cụ AI và Git tiếp tục hoạt động như trước.

[**Cài đặt cho VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Dùng thử trên trình duyệt, không cần cài đặt**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Mở bản demo với đặc tả mẫu**](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

Hoạt động trên VS Code, Cursor, Kiro và Antigravity.

![Giới thiệu nhanh về Ultimate Spec Explorer](docs/media/ultimate-spec-explorer-teaser.gif)

## Demo

Mở ngay trên trình duyệt, không cần cài đặt. Mỗi demo là một dự án mẫu nhỏ, bạn sửa thoải mái và tải lại trang để về bản gốc.

| Định dạng | Demo | Nội dung |
|---|---|---|
| Thư mục specs (mặc định) | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/) | Epic, user story, wireframe và sơ đồ |
| BMAD Method | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/bmad/) | Epic và story, trạng thái lấy từ từng file story |
| OpenSpec | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/openspec/) | Các change kèm task, và change đã lưu trữ |
| Spec Kit | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/spec-kit/) | Thư mục tính năng gồm user story và task |
| Kiro | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/kiro/) | Requirements, design và tasks trong `.kiro/specs` |
| AWS AI-DLC | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/ai-dlc/) | Intent, unit of work và story |
| Superpowers | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/superpowers/) | Tài liệu thiết kế và kế hoạch triển khai |
| GSD | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/gsd/) | Các phase và plan trong `.planning` |
| Backlog.md | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/backlog-md/) | Milestone, task và subtask |

## Bắt đầu

![Ba bước được đánh số: nhấn nút Ultimate Spec Explorer ở bên trái, chọn một đặc tả, hoặc tìm kiếm tất cả](docs/media/readme/01-get-started.png)

1. **Cài đặt** tiện ích từ Visual Studio Marketplace.
2. **Mở thư mục** chứa các đặc tả của bạn.
3. **Nhấn nút Ultimate Spec Explorer** trên thanh bên trái cùng. Các đặc tả của bạn sẽ hiện trong danh sách **Spec Files**.
4. **Chọn một đặc tả**, hoặc bắt đầu từ trang **Home**: các mục đánh dấu, tệp gần đây và ô tìm kiếm.

Tệp Markdown tự động mở tại đây. Để xem văn bản thô, chọn **Reopen Editor With… → Text Editor**.

## Tìm bất kỳ đặc tả nào trong vài giây

![Gõ vào ô tìm kiếm sẽ liệt kê các mục đánh dấu, tệp và tiêu đề khớp; biểu tượng đánh dấu dùng để đánh dấu đặc tả; các mục đánh dấu được nhóm trong thư mục](docs/media/readme/02-search-bookmarks.png)

Gõ vào ô tìm kiếm ở trên cùng. Kết quả được nhóm thành: mục đánh dấu, tệp, tiêu đề và nội dung khớp trong toàn bộ thư mục.

Mặc định, tìm kiếm đọc các đặc tả và tệp dữ liệu (Markdown, văn bản, JSON, YAML, CSV và các định dạng tương tự). Chuyển sang **All files** bên dưới kết quả để bao gồm cả mã nguồn. Để tìm trong một thư mục, nhấn chuột phải vào thư mục trong danh sách tệp và chọn **Search in This Folder**, hoặc dùng nút tìm kiếm nhỏ bên cạnh thư mục trong kết quả.

Nhấn **biểu tượng đánh dấu** cạnh ô tìm kiếm để đánh dấu một đặc tả, hoặc một mục riêng trong đó. Nhóm các mục đánh dấu vào thư mục, ví dụ mỗi bản phát hành một thư mục.

## Xem chính xác AI đã thay đổi gì

![Một bảng với giá trị cũ bị gạch đỏ, giá trị mới màu xanh lá, và Accept / Reject ở mỗi hàng có thay đổi](docs/media/readme/03-review-changes.png)

Khi một trợ lý AI hoặc đồng nghiệp chỉnh sửa đặc tả, các thay đổi được đánh dấu ngay tại vị trí xảy ra. Từ bị xóa có màu đỏ, từ được thêm có màu xanh lá, và ô trong bảng hiển thị cũ → mới.

- **Chấp nhận hoặc từ chối** từng thay đổi, hoặc cả tệp một lần.
- Danh sách **Changes** hiển thị mọi đặc tả đã thay đổi kể từ lần bạn xem lần cuối, kể cả các tệp đã đóng vào thời điểm đó. Các tệp đến qua Git (pull, merge, checkout, rebase) không được liệt kê: chỉ có thay đổi do bạn và công cụ của bạn tạo ra.
- Vị trí đọc của bạn được giữ nguyên khi tệp cập nhật.

## So sánh với bất kỳ phiên bản cũ nào

![Một phiên bản cũ được chọn trong History, với các từ đã thay đổi kể từ đó được đánh dấu trong đặc tả](docs/media/readme/04-history.png)

Mở **History** trong thanh bên và chọn một phiên bản cũ. Các khác biệt của phiên bản đó được đánh dấu trong đặc tả, giống như cách đánh dấu thay đổi của AI. Nếu cần, bạn có thể khôi phục lại cách diễn đạt cũ; nó sẽ quay lại dưới dạng một chỉnh sửa chưa lưu để bạn kiểm tra trước.

Lịch sử cần thư mục được quản lý bằng Git, công cụ mà hầu hết các nhóm đã sử dụng.

## Phản hồi chính xác cho AI của bạn

![Cite for Chat qua ba bước: chọn văn bản, hoặc nhấn vào hàng bảng, rồi dán vào khung chat AI cùng tệp, số dòng và ghi chú](docs/media/readme/05-cite-for-chat.png)

Bật **Cite for Chat**, rồi chỉ vào phần cần chỉnh sửa:

- chọn một câu,
- nhấn vào một hàng bảng,
- kéo một khung qua hình ảnh hoặc sơ đồ,
- hoặc thêm ghi chú cho cả tệp từ danh sách Spec Files.

Viết một ghi chú ngắn cho mỗi mục. Mọi thứ được sao chép trong một lần. Dán vào khung chat AI, và AI sẽ nhận được tên tệp, đúng các dòng và ghi chú của bạn.

## Thảo luận với người đánh giá

![Một bình luận trên một câu, với phần trả lời và các nút Reply / Resolve trong thanh bên](docs/media/readme/06-comments.png)

Bình luận trên một câu, một hàng bảng hoặc cả một phần. Trả lời, đánh dấu đã giải quyết, và xem ai đã viết gì sau khi tệp được lưu vào Git. Bình luận được lưu bên trong đặc tả, nên đi cùng đặc tả.

## Chỉnh sửa như một tài liệu

![Menu cột của một bảng: chèn, cố định, sao chép dưới dạng CSV hoặc Markdown, mở toàn màn hình](docs/media/readme/07-tables.png)

Nhấn vào bất kỳ đâu và gõ. Thêm tiêu đề, danh sách, khối ghi chú, hộp kiểm, liên kết và mã từ thanh công cụ.

Bảng hoạt động như bảng tính:

- chèn, di chuyển và đổi kích thước hàng và cột;
- cố định các cột đầu khi cuộn ngang;
- dán trực tiếp từ Excel;
- mở một bảng rộng toàn màn hình.

Khi lưu, chỉ những dòng bạn đã sửa được thay đổi, nên người đánh giá thấy các khác biệt nhỏ và gọn gàng.

## Sơ đồ ngay trong đặc tả

![Sơ đồ lưu đồ đăng ký được viết dưới dạng văn bản trong đặc tả và hiển thị thành sơ đồ, với nút Present](docs/media/readme/08-diagrams.png)

Sơ đồ Mermaid viết trong đặc tả sẽ hiển thị thành hình: sơ đồ luồng, sơ đồ tuần tự, mô hình dữ liệu, use case, C4 và Gantt. Bạn có thể phóng to, trình chiếu toàn màn hình, hoặc chỉnh sửa rồi lưu lại.

Trang và sơ đồ HTML hiển thị như trong trình duyệt. Kỹ năng **Ultimate Diagram** đi kèm giúp trợ lý AI vẽ chúng. Chấp nhận lời mời khi khởi chạy lần đầu, hoặc chạy **Ultimate Spec Explorer: Install Ultimate Diagram Skill** sau.

## Theo dõi liên kết mà không mất vị trí

![Nhấn vào liên kết đến một đặc tả khác sẽ mở phần đó ngay bên dưới liên kết](docs/media/readme/09-linked-specs.png)

Nhấn vào liên kết đến một đặc tả khác để mở phần được liên kết ngay bên dưới liên kết, hoặc xem trước trong một cửa sổ nhỏ. Mở trong tab riêng khi bạn cần xem thêm.

![Liên kết web trong bảng, một bảng thiết kế, được xem trước trong một tấm phủ lên đặc tả, với nút Open in Tab](docs/media/readme/10-external-links.png)

Các liên kết web trong bảng, chẳng hạn như bảng thiết kế hoặc trang chính sách, mở trong một tấm phủ lên đặc tả. Dùng **Open in Tab** để mở trang trong trình duyệt. Một số trang web không cho phép xem trước; hãy mở các trang đó trong trình duyệt.

Sắp xếp lại tự do: kéo một đặc tả vào thư mục khác, hoặc đổi tên, trong danh sách **Spec Files**. Các liên kết đến nó từ đặc tả khác sẽ được cập nhật cho bạn, và bạn thấy những tệp nào sẽ thay đổi trước khi có gì di chuyển.

## Mở được nhiều hơn Markdown

Ngoài đặc tả, Ultimate Spec Explorer còn hiển thị:

- tệp Mermaid (`.mmd`, `.mermaid`) và trang HTML;
- hình ảnh và PDF;
- bảng tính Excel (`.xlsx`) và tệp CSV / TSV;
- email (`.eml`, `.msg`);
- tệp văn bản, JSON và YAML.

Các loại khác sẽ mở bằng trình xem thông thường của trình soạn thảo.

## Hai cách sử dụng

| | Trong VS Code, Cursor, Kiro hoặc Antigravity | Trên trình duyệt |
|---|---|---|
| **Phù hợp nhất cho** | Làm việc hằng ngày cạnh khung chat AI | Xem nhanh mà không cần cài đặt gì |
| **Tệp của bạn** | Thư mục đang mở trong trình soạn thảo | Một thư mục bạn chọn trong Chrome hoặc Edge trên máy tính |
| **Lịch sử phiên bản** | Có | Không |
| **Di chuyển và đổi tên tệp** | Có, liên kết tự cập nhật | Có, liên kết tự cập nhật |
| **Quyền riêng tư** | Tệp ở lại trong thư mục của bạn | Tệp ở lại trên máy tính; không tải lên bất cứ thứ gì |

Để dùng phiên bản trình duyệt, mở [ứng dụng web](https://khanhchungoc.github.io/ultimate-spec-workspace/), chọn thư mục của bạn và duyệt.

## Yêu cầu

VS Code 1.85 trở lên, hoặc một phiên bản Cursor, Kiro hoặc Antigravity gần đây.

<!-- ext-readme:skip-start -->
## Dành cho lập trình viên

```bash
npm install
npm test
npm run build
```

Chạy ứng dụng web cục bộ:

```bash
npm run dev --workspace=packages/web
```

Lớp dùng chung nằm trong `packages/ui-core`. Tiện ích IDE và ứng dụng web chỉ là các adapter mỏng bao quanh nó.

`packages/ide-ext/README.md` (trang Marketplace) được tạo từ README tiếng Anh `README.md` bằng `npm run build --workspace=packages/ide-ext`. Sửa tệp `README.md` đó, không sửa tệp được tạo ra. Các phần nằm giữa dấu `ext-readme:skip` sẽ không xuất hiện trong trang đó.

README tiếng Việt (`README.vi.md`) là bản dịch thủ công và không được đồng bộ tự động. Khi thay đổi `README.md`, hãy cập nhật cả bản này.

Ảnh chụp màn hình README được tạo bằng `node scripts/demo-video/capture-readme-shots.mjs`.

<details>
<summary>Xuất bản và ghi chú phát hành</summary>

Mỗi lần đẩy lên `main` sẽ xuất bản phiên bản web lên GitHub Pages. Đặt **Settings → Pages → Source** thành **GitHub Actions**.

GitHub Actions đóng gói tiện ích cho Visual Studio Marketplace khi một GitHub Release được xuất bản. Marketplace trusted publishing sử dụng:

- Repository owner: `khanhchungoc`
- Repository: `ultimate-spec-workspace`
- Workflow: `package-vsix.yml`
- Environment: để trống

Đặt tên bản phát hành (tag của nó) theo phiên bản cần xuất bản, ví dụ `1.2.3` hoặc `v1.2.3`: workflow sẽ đóng gói đúng phiên bản đó bất kể commit nào mà bản phát hành nhắm tới. Mỗi bản phát hành lên Marketplace cần một phiên bản mới, cao hơn bản trước. Một GitHub pre-release sẽ được đóng gói thành pre-release trên Marketplace.

</details>
<!-- ext-readme:skip-end -->

## Giấy phép

[MIT](LICENSE)
