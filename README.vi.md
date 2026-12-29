# Ultimate Spec Explorer

**Ngôn ngữ:** [English](README.md) · Tiếng Việt

**Được tạo bởi một BA, dành cho BA (và tất cả những người khác).**

Đọc, xem xét và chỉnh sửa đặc tả của bạn như một tài liệu thực sự, với trợ lý AI ngay bên cạnh. Các tệp của bạn vẫn là Markdown thuần, nên các công cụ AI và Git tiếp tục hoạt động như trước.

[**Cài đặt cho VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Dùng thử trên trình duyệt, không cần cài đặt**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Mở bản demo với đặc tả mẫu**](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

Hoạt động trên VS Code, Cursor, Kiro và Antigravity.

![Giới thiệu nhanh: dán ghi chú vào khung chat AI, chỉnh sửa của AI được đánh dấu trong đặc tả, và bảng user story](docs/media/ultimate-spec-explorer-teaser.gif)

## Demo

Mở ngay trên trình duyệt, không cần cài đặt. Mỗi demo là một dự án mẫu nhỏ, bạn sửa thoải mái và tải lại trang để về bản gốc.

| Định dạng | Demo | Nội dung |
|---|---|---|
| Thư mục specs (mặc định) | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/) | Epic, user story, wireframe và sơ đồ |
| BMAD Method | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/bmad/) | Initiative, epic và story của BMAD 7, gồm cả story đã lên kế hoạch trong `tickets.toml` |
| OpenSpec | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/openspec/) | Các change kèm task, và change đã lưu trữ |
| Spec Kit | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/spec-kit/) | Thư mục tính năng gồm user story và task |
| Kiro | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/kiro/) | Requirements, design và tasks trong `.kiro/specs` |
| AWS AI-DLC | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/ai-dlc/) | Intent, unit of work và story |
| Superpowers | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/superpowers/) | Tài liệu thiết kế và kế hoạch triển khai |
| GSD | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/gsd/) | Các phase và plan trong `.planning` |
| Backlog.md | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/backlog-md/) | Milestone, task và subtask |

## Bắt đầu

![Nhấn biểu tượng Ultimate Spec Explorer được làm nổi bật ở thanh bên trái, chọn một đặc tả trong danh sách, hoặc tìm kiếm](docs/media/readme/01-get-started.gif)

1. **Cài đặt** tiện ích từ Visual Studio Marketplace.
2. **Mở thư mục** chứa các đặc tả của bạn.
3. **Nhấn biểu tượng Ultimate Spec Explorer** trên thanh ngoài cùng bên trái. Các tệp của bạn hiện trong danh sách bên cạnh.
4. **Chọn một đặc tả**, hoặc bắt đầu từ trang **Home**: ô tìm kiếm, bản đồ các epic và story, đặc tả vừa thay đổi, tệp gần đây và các mục đánh dấu.

Tệp Markdown tự động mở tại đây. Để xem văn bản thô, chọn **⋯ → View raw**.

## Mở từ bất kỳ đâu trong VS Code

![Ba nút mở Spec Explorer, lần lượt được làm nổi bật: thanh bên trái, thanh dưới cùng, và phía trên tệp đang mở](docs/media/readme/01-open-anywhere.gif)

| Nút | Vị trí | Mở ra |
|---|---|---|
| Biểu tượng **Ultimate Spec Explorer** | Thanh ngoài cùng bên trái | Danh sách tệp của bạn |
| Nút **Spec Browser** | Thanh dưới cùng | Tệp bạn đang mở, hoặc trang **Home** nếu không có tệp nào đang mở |
| Biểu tượng **Ultimate Spec Explorer** | Góc trên bên phải, khi có một tab tệp đang mở | Tệp trong tab đó |

Nếu Spec Explorer không hiển thị được tệp đang mở, chẳng hạn mã nguồn, hai nút cuối sẽ mở trang **Home**.

Liên kết đến một dòng trong tệp Markdown, ví dụ `spec.md#L70` trong khung chat AI, sẽ mở tại đây đúng dòng đó. Muốn giữ trình soạn thảo văn bản, hãy tắt thiết lập VS Code `baSpecBrowser.openLineLinksInViewer`.

## Tìm bất kỳ đặc tả nào trong vài giây

![Gõ một từ rồi nhấn Enter để mở trang kết quả đầy đủ; nhấn vào một kết quả để mở đặc tả đúng vị trí đó](docs/media/readme/02-search.gif)

Gõ vào ô tìm kiếm ở trên cùng rồi nhấn **Enter**. **Trang tìm kiếm** hiển thị mọi kết quả trong thư mục: mục đánh dấu, thư mục, tệp, tiêu đề và nội dung. Mỗi kết quả nội dung cho biết nó nằm dưới tiêu đề nào, nên bạn phân biệt được các kết quả trước khi mở.

Tìm kiếm đọc các đặc tả và tệp dữ liệu. Bật **All files** để tìm cả trong mã nguồn. Nhấn vào thanh địa chỉ, hoặc bấm `Ctrl+L`, để mở các thư mục theo dạng cột kèm ô tìm kiếm. Việc tìm kiếm chỉ trong thư mục bạn đang chọn. Mục đầu tiên của đường dẫn là chính workspace. Bạn cũng có thể nhấn chuột phải vào một thư mục và chọn **Search in This Folder**.

Nhấn vào một thư mục trong đường dẫn ở trên cùng để duyệt theo **cột**, tới tận các tiêu đề của tệp, mà không rời đặc tả đang đọc. Tệp không có tiêu đề hiển thị thời điểm sửa lần cuối và, nếu dùng Git, người đã sửa. Kéo một tệp hoặc thư mục thả vào thư mục khác để di chuyển. Nhấn nút cạnh ô tìm kiếm để giữ các cột mở phía trên đặc tả. Nếu thư mục của bạn chưa có đặc tả, trang Home cũng hiển thị các cột.

Nhấn **biểu tượng đánh dấu** trong ô tìm kiếm để lưu lại một đặc tả, hoặc một mục riêng trong đó. Nhóm các mục đánh dấu vào thư mục, ví dụ mỗi bản phát hành một thư mục.

## Làm việc với hai thư mục cạnh nhau

![Mở một thư mục ở chế độ chia đôi, kéo một đặc tả vào đó và cập nhật các liên kết đến đặc tả](docs/media/readme/03-split-folders.gif)

Nhấn chuột phải vào một thư mục và chọn **Open in Split View**. Danh sách tệp sẽ hiển thị hai nơi cùng lúc, để bạn so sánh hoặc kéo đặc tả từ nơi này sang nơi kia.

Khi bạn di chuyển hoặc đổi tên một đặc tả, các liên kết đến nó từ đặc tả khác được cập nhật cho bạn. Bạn thấy những tệp nào sẽ thay đổi trước khi có gì di chuyển.

## Xem epic và story trên một bảng

![Mở một epic từ mục Specs dưới dạng bảng, chuyển sang dạng danh sách và mở một story từ thẻ của nó](docs/media/readme/04-board.gif)

Nếu thư mục của bạn có epic, feature hoặc user story, mục **Specs** bên dưới danh sách tệp sẽ hiển thị chúng dưới dạng cây. Trỏ vào một epic để xem bao nhiêu story của nó đã đóng. Nhấn vào một epic để xem các story trong ba cột: Open, In progress và Closed. Nhấn vào một thẻ để đọc story ngay phía trên bảng, hoặc nhấn vào tiêu đề của thẻ để mở toàn trang. Nếu một epic, feature hoặc story có thư mục riêng, các tệp khác trong đó hiển thị cùng với nó, và khi nhấn vào, tệp mở ra phía trên bảng. Chọn **List** để xem các story đó theo hàng, kèm trạng thái, độ ưu tiên và tiến độ. Tìm theo tên epic, feature hoặc story để tập trung vào một phần, hoặc sắp xếp theo **Last updated** để xem các thay đổi mới nhất trước. Nhấn **Columns** để chọn cột cho từng trạng thái, ví dụ để chuyển trạng thái riêng "QA Passed" sang Closed. Lựa chọn này chỉ dành cho bạn và không bao giờ thay đổi tệp.

Ghim một epic hoặc một mục cha khác bằng nút **pin** để giữ nó ở đầu bảng, danh sách và Home. Các mục ghim là thiết lập cá nhân cho workspace của bạn và không được lưu trong `.spec-explorer.yaml`.

Bảng đọc các tệp Markdown bạn đã có và không bao giờ thay đổi chúng. Tệp nằm sau một liên kết tượng trưng (symbolic link) chỉ hiển thị một lần. Thư mục được liên kết nằm ngoài workspace chỉ được đọc sau khi bạn cho phép, ngay trên bảng hoặc trên trang Spec folders. Lựa chọn này chỉ có hiệu lực trên máy của bạn. Trong VS Code, tiện ích cũng tìm đặc tả ở chế độ nền sau khi khởi động. Thanh trạng thái hiển thị số đặc tả tìm được, và một thông báo cho bạn biết một lần cho mỗi dự án. [Dùng thử với đặc tả mẫu](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/).

## Phản hồi chính xác cho AI của bạn

![Chọn văn bản và một hàng bảng, thêm ghi chú cho từng mục, rồi dán vào khung chat AI](docs/media/readme/05-cite-for-chat.gif)

Bật **Cite to AI**, rồi chỉ vào phần cần chỉnh sửa:

- chọn một câu,
- nhấn vào một hàng bảng,
- kéo một khung qua hình ảnh hoặc sơ đồ,
- hoặc thêm ghi chú cho cả tệp hay thư mục từ danh sách tệp.

Viết một ghi chú ngắn cho mỗi mục. Mọi thứ được sao chép trong một lần. Dán vào khung chat AI, và AI sẽ nhận được tên tệp, đúng các dòng và ghi chú của bạn.

## Xem chính xác AI đã thay đổi gì (Beta)

![Bật đánh dấu thay đổi trong Settings, sau đó chỉnh sửa của AI được đánh dấu trong bảng và được chấp nhận](docs/media/readme/06-review-changes.gif)

Tính năng này tắt cho đến khi bạn bật: mở **⋯ → Settings** và đặt **Outside change highlights** thành **On**.

Từ đó, khi một trợ lý AI hoặc đồng nghiệp chỉnh sửa đặc tả, các thay đổi được đánh dấu ngay tại vị trí xảy ra. Từ bị xóa có màu đỏ, từ được thêm có màu xanh lá, và ô trong bảng hiển thị cũ → mới.

- **Chấp nhận hoặc từ chối** từng thay đổi, hoặc cả tệp một lần.
- Danh sách **Changes** ở góc màn hình hiển thị mọi đặc tả đã thay đổi kể từ lần bạn xem lần cuối. Các tệp đến qua Git, chẳng hạn khi pull, không được liệt kê.

## Chỉnh sửa như một tài liệu

![Gõ vào một ô của bảng, mở menu cột và xem bảng toàn màn hình](docs/media/readme/07-tables.gif)

Nhấn vào bất kỳ đâu và gõ. Thêm tiêu đề, danh sách, khối ghi chú, hộp kiểm, liên kết và mã từ thanh công cụ. Văn bản, bảng và hình ảnh bạn dán từ Word, Excel hoặc trang web được chuyển thành Markdown gọn gàng.

Bảng hoạt động như bảng tính:

- chèn, di chuyển và đổi kích thước hàng và cột;
- cố định các cột đầu khi cuộn ngang;
- sao chép dưới dạng CSV hoặc Markdown;
- mở một bảng rộng toàn màn hình.

Khi lưu, chỉ những dòng bạn đã sửa được thay đổi, nên người đánh giá thấy các khác biệt nhỏ và gọn gàng. Nếu lỡ hủy các chỉnh sửa, bạn có vài giây để nhấn **Undo** và lấy lại chúng.

### Tiêu chí chấp nhận dưới dạng bảng

![Các bước Given / When / Then có màu, được chuyển thành bảng với mỗi kịch bản một hàng](docs/media/readme/08-acceptance-criteria.gif)

Các bước Given / When / Then được tô màu để dễ đọc. Nhấn **Table** để xem mỗi kịch bản trên một hàng và chỉnh sửa ngay tại đó. Tệp vẫn giữ định dạng gốc.

## Sơ đồ và wireframe ngay trong đặc tả

![Sơ đồ luồng đăng ký được viết bằng văn bản, hiển thị thành sơ đồ và mở toàn màn hình](docs/media/readme/09-diagrams.gif)

Sơ đồ Mermaid viết trong đặc tả sẽ hiển thị thành hình: sơ đồ luồng, sơ đồ tuần tự, sơ đồ trạng thái, mô hình dữ liệu, use case, C4 và Gantt. Bấm vào sơ đồ để di chuyển và phóng to, kéo thanh nắm bên dưới để đổi chiều cao. Bạn cũng có thể mở toàn màn hình, hoặc bấm **Edit** để chỉnh sửa rồi lưu lại.

![Một màn hình vẽ bằng ký tự, hiển thị thành bản phác thảo vẽ tay](docs/media/readme/10-wireframes.gif)

Các màn hình mà AI vẽ bằng ký tự sẽ hiển thị thành bản phác thảo vẽ tay. Nhấn **ASCII** để xem văn bản gốc.

Trang và sơ đồ HTML hiển thị như trong trình duyệt. Kỹ năng **Ultimate Diagram** đi kèm giúp trợ lý AI vẽ chúng. Để thêm kỹ năng này, mở Command Palette và chạy **Ultimate Spec Explorer: Install Ultimate Diagram Skill**.

## Thảo luận với người đánh giá

![Trả lời một bình luận trên một câu, rồi đánh dấu đã giải quyết](docs/media/readme/11-comments.gif)

Bình luận trên một câu, một hàng bảng hoặc cả một phần. Trả lời, đánh dấu đã giải quyết, và xem ai đã viết gì sau khi tệp được lưu vào Git. Bình luận được lưu bên trong đặc tả, nên đi cùng đặc tả.

## Xem lịch sử của một đặc tả

![Chọn một phiên bản trong File info, History; các từ mà phiên bản đó thay đổi được đánh dấu trong đặc tả](docs/media/readme/12-history.gif)

Mở thanh bên phải và xem mục **File info → History**. Chọn một phiên bản để xem phiên bản đó đã thay đổi gì, được đánh dấu ngay trong đặc tả. **Restore this version** đưa văn bản cũ trở lại dưới dạng một chỉnh sửa chưa lưu để bạn kiểm tra trước.

Lịch sử cần thư mục được quản lý bằng Git, công cụ mà hầu hết các nhóm đã sử dụng. Nếu thư mục của bạn chưa có, nhấn chuột phải vào thư mục và chọn **Show More → Turn on Version History**.

## Lưu và chia sẻ công việc bằng Git

![Thẻ Changes liệt kê ba tệp; Commit & Push hỏi nội dung mô tả rồi gửi chúng đi](docs/media/readme/13-commit-and-push.gif)

Thẻ **Changes** phía trên danh sách tệp hiển thị các tệp bạn chưa commit. Nhấn **Commit & Push**, kiểm tra nội dung mô tả, và thay đổi của bạn được gửi đến cả nhóm. Bạn cũng có thể hủy những thay đổi không cần.

## Theo dõi liên kết mà không mất vị trí

![Nhấn vào liên kết đến một đặc tả khác để xem nó phủ lên trang; đóng lại để trở về đúng vị trí cũ](docs/media/readme/14-linked-specs.gif)

Nhấn vào liên kết đến một đặc tả khác để đọc nó trong khung xem trước phủ lên trang của bạn. Đóng lại để tiếp tục ở vị trí cũ, hoặc chọn **Open in Tab** khi bạn cần xem thêm. Liên kết web mở trong trình duyệt.

## Mở được nhiều hơn Markdown

Ngoài đặc tả, Ultimate Spec Explorer còn hiển thị:

- tệp Mermaid (`.mmd`, `.mermaid`) và trang HTML;
- hình ảnh và PDF;
- tệp Word (`.docx`), theo từng trang như trong Word;
- slide PowerPoint (`.pptx`);
- bảng tính Excel (`.xlsx`) và tệp CSV / TSV;
- email (`.eml`, `.msg`);
- tệp văn bản, log, JSON, YAML, TOML, INI và XML;
- JSON Lines (`.jsonl`, `.ndjson`) và JSON có chú thích (`.jsonc`);
- kiểm thử Gherkin (`.feature`) và tệp SQL.

Các loại khác sẽ mở bằng trình xem thông thường của trình soạn thảo.

## Hai cách sử dụng

| | Trong VS Code, Cursor, Kiro hoặc Antigravity | Trên trình duyệt |
|---|---|---|
| **Phù hợp nhất cho** | Làm việc hằng ngày cạnh khung chat AI | Xem nhanh mà không cần cài đặt gì |
| **Tệp của bạn** | Thư mục đang mở trong trình soạn thảo | Một thư mục bạn chọn trong Chrome hoặc Edge trên máy tính |
| **Bảng epic và story** | Có | Có |
| **Di chuyển và đổi tên tệp** | Có, liên kết tự cập nhật | Có, liên kết tự cập nhật |
| **Lịch sử phiên bản, Commit & Push** | Có | Không |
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

Các đoạn video ngắn trong README được quay bằng `node scripts/demo-video/record-readme-clips.mjs` (cách cài đặt: [scripts/demo-video](scripts/demo-video/README.md)).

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
