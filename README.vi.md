# Ultimate Spec Explorer

**Ngôn ngữ:** [English](README.md) · Tiếng Việt

**Được tạo bởi một BA, dành cho BA (và tất cả những người khác).**

Đọc, xem xét và chỉnh sửa đặc tả của bạn như một tài liệu thực sự, với trợ lý AI ngay bên cạnh. Các tệp của bạn vẫn là Markdown thuần, nên các công cụ AI và Git tiếp tục hoạt động như trước.

[**Cài đặt cho VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Dùng thử trên trình duyệt, không cần cài đặt**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Mở bản demo với đặc tả mẫu**](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

Hoạt động trên VS Code, Cursor, Kiro và Antigravity.

[![Phát video giới thiệu sản phẩm](docs/media/product-demo-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#product-demo)

## Bắt đầu

[![Phát video: cách bắt đầu](docs/media/getting-started-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#getting-started)

1. Cài tiện ích từ kho tiện ích của trình soạn thảo bạn dùng: VS Code, Cursor, Kiro hoặc Antigravity. Ba trình soạn thảo sau dùng Open VSX.
2. Mở thư mục chứa các đặc tả của bạn.
3. Mở Spec Explorer bằng một trong các nút sau:
   - Biểu tượng **Ultimate Spec Explorer** trên thanh ngoài cùng bên trái hiện danh sách tệp của bạn.
   - Nút **Spec Browser** ở thanh dưới cùng mở tệp bạn đang xem, hoặc trang **Home**.
   - Biểu tượng **Ultimate Spec Explorer** ở góc trên bên phải của một tab tệp mở tệp đó.
4. Chọn một đặc tả, hoặc bắt đầu từ trang **Home**. Home có ô tìm kiếm, bản đồ story, đặc tả vừa thay đổi, tệp gần đây và các mục đánh dấu.

Tệp Markdown tự động mở tại đây. Để xem văn bản thô, chọn **⋯ → View raw**.

Nếu Spec Explorer không hiển thị được tệp đang mở, chẳng hạn mã nguồn, hai nút cuối sẽ mở trang **Home**. Liên kết đến một dòng, ví dụ `spec.md#L70` trong khung chat AI, mở tại đây đúng dòng đó. Muốn giữ trình soạn thảo văn bản, hãy tắt thiết lập VS Code `baSpecBrowser.openLineLinksInViewer`.

## Xem đặc tả trên bảng hoặc danh sách

![Bảng epic với các cột Open, In progress và Closed cho BMAD Method, bên dưới là các bảng nhỏ của AWS AI-DLC, Spec Kit và Kiro](docs/media/readme/feature-board.png)

Nếu thư mục của bạn có epic, feature hoặc user story, mục **Specs** hiển thị chúng dưới dạng cây.

- Nhấn vào một epic để xem các story trong ba cột: Open, In progress và Closed.
- Chọn thẻ **List** để xem các story đó theo hàng, kèm trạng thái, độ ưu tiên và tiến độ.
- Nhấn vào một thẻ để đọc story ngay phía trên bảng. Nhấn **Open** để mở toàn trang.
- Ghim một epic bằng nút **pin** để giữ nó ở đầu. Mục ghim là của riêng bạn, cả nhóm không thấy.
- Tìm theo tên, hoặc sắp xếp theo **Last updated**.
- Trong menu **…**, chọn **Columns…** để chọn cột cho từng trạng thái. Lựa chọn này chỉ dành cho bạn.

Bảng đọc các tệp Markdown của bạn và không bao giờ thay đổi chúng. Tệp nằm sau một liên kết tượng trưng (symbolic link) chỉ hiển thị một lần. Thư mục được liên kết nằm ngoài workspace chỉ được đọc sau khi bạn cho phép. Tiện ích cũng tìm đặc tả sau khi khởi động, và thanh trạng thái hiển thị số đặc tả tìm được.

Bảng hỗ trợ các định dạng dưới đây. Mở demo trên trình duyệt, không cần cài đặt. Bạn sửa thoải mái, tải lại trang để về bản gốc.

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

## Xem toàn cảnh trên Home

![Trang Home có bản đồ story: mỗi epic một hàng, mỗi story một ô](docs/media/readme/feature-story-map.png)

Bản đồ story trên **Home** hiển thị mỗi epic một hàng và mỗi story một ô nhỏ. Bạn thấy tình trạng công việc trước khi mở tệp nào.

## Tiết kiệm chỗ: duyệt tệp không cần thanh bên

![Một đặc tả mở cạnh khung chat AI, thanh tệp bên trái đã đóng. Các cột thư mục mở ra từ đường dẫn ở trên cùng và kết thúc bằng các tiêu đề của tệp](docs/media/readme/feature-folder-columns.png)

Bạn không cần thanh tệp bên trái, nên đặc tả vừa vặn ở chế độ chia đôi cạnh khung chat AI.

- Nhấn vào một thư mục hoặc tệp trên đường dẫn ở trên cùng. Các thư mục mở theo dạng cột, tới tận tiêu đề của tệp.
- Hoặc bấm `Ctrl+L` để tìm trong thư mục bạn đang chọn.
- Kéo một tệp hoặc thư mục vào thư mục khác để di chuyển.
- Nhấn nút cạnh ô tìm kiếm để giữ các cột mở phía trên đặc tả.

## Cite to AI

![Một câu và một hàng bảng được chọn trong đặc tả, và khung chat AI đã dán tên tệp, số dòng và ghi chú](docs/media/readme/feature-cite.png)

Bật **Cite to AI**, rồi chỉ vào phần cần sửa:

- chọn một câu,
- nhấn vào một hàng bảng,
- kéo một khung trên hình ảnh hoặc sơ đồ,
- hoặc thêm ghi chú cho cả tệp hay thư mục từ danh sách tệp.

Viết một ghi chú ngắn cho mỗi mục. Mọi thứ được sao chép trong một lần. Dán vào khung chat AI, và AI nhận được tên tệp, đúng các dòng và ghi chú của bạn.

## Đọc tệp Word, Excel và PDF

![Tài liệu Word, tệp PDF và trang tính Excel hiển thị trong Spec Explorer](docs/media/readme/feature-previews.png)

Tệp Word hiển thị theo từng trang, tệp Excel hiển thị theo từng trang tính, và tệp PDF hiển thị theo trang.

Với **Cite to AI**, bạn có thể thêm ghi chú cho cả một tệp Word, Excel hoặc PDF từ danh sách tệp.

Spec Explorer còn hiển thị:

- tệp Mermaid (`.mmd`, `.mermaid`) và trang HTML,
- hình ảnh, slide PowerPoint (`.pptx`), và tệp CSV hoặc TSV,
- email (`.eml`, `.msg`),
- tệp văn bản, log, JSON, YAML, TOML, INI và XML,
- JSON Lines (`.jsonl`, `.ndjson`) và JSON có chú thích (`.jsonc`),
- kiểm thử Gherkin (`.feature`) và tệp SQL.

Các loại khác mở bằng trình xem thông thường của trình soạn thảo.

## Xem bình luận Jira và Azure DevOps ngay cạnh đặc tả

![Thẻ Comments cạnh đặc tả, với bình luận của ticket từ Jira và từ Azure DevOps](docs/media/readme/feature-tickets.png)

Bình luận của ticket gắn với đặc tả hiển thị ở cuối đặc tả và trong thẻ **Comments**. Lần đầu, chọn Jira hoặc Azure DevOps ngay tại đó. Tính năng này chỉ có trong tiện ích của trình soạn thảo, không có trên trình duyệt.

- **Azure DevOps** cần Azure CLI (`az`) kèm phần mở rộng `azure-devops`. Đăng nhập bằng `az login`.
- **Jira** cần Atlassian TWG CLI (`twg`). Đăng nhập bằng `twg login`.

Spec Explorer tìm ticket từ liên kết hoặc mã số trong đặc tả. Nếu không tìm thấy, bạn dán liên kết ticket một lần. Sau đó nó học cách các đặc tả của bạn ghi tên ticket.

Bạn có thể thêm bình luận, trả lời, và gửi một bình luận cho AI bằng **Cite to AI**. Mỗi câu trả lời đính kèm tối đa 4 ảnh, mỗi ảnh tối đa 5 MB. Một số trang Jira chặn tải ảnh lên.

## Đọc Given / When / Then

![Các bước Given, When, Then có màu kèm bảng Examples, và hai kịch bản đó ở dạng bảng](docs/media/readme/feature-gherkin.png)

Các bước được tô màu. Nhấn **Table** để xem mỗi kịch bản trên một hàng, kèm bảng **Examples**, và sửa ngay tại đó. Tệp vẫn giữ định dạng gốc.

## Vẽ bằng Mermaid

![Sơ đồ luồng có làn bơi với một bước đang được bấm và các đường nối của nó được tô nổi, bên dưới là sơ đồ mô hình dữ liệu](docs/media/readme/feature-mermaid.png)

Văn bản Mermaid trong đặc tả hiển thị thành hình: sơ đồ luồng, sơ đồ tuần tự và sơ đồ trạng thái, mô hình dữ liệu, use case, C4 và Gantt. Các nhóm trong sơ đồ luồng hiển thị thành làn bơi (swimlane).

- Ở một dòng mới, gõ `/` và chọn **Diagram**. Trình vẽ toàn màn hình mở ra. Nhấn **Done** để lưu.
- Bấm vào sơ đồ để di chuyển và phóng to. Kéo thanh nắm bên dưới để đổi chiều cao.
- Mở toàn màn hình, hoặc nhấn **Edit** rồi lưu lại.
- Trong sơ đồ luồng, bấm vào một bước để lần theo các đường nối của nó.

Sơ đồ và trang HTML hiển thị như trong trình duyệt. Để giúp AI vẽ chúng, mở Command Palette và chạy **Ultimate Spec Explorer: Install Ultimate Diagram Skill**.

## Xem wireframe bằng ký tự

![Một màn hình viết bằng ký tự, và chính màn hình đó ở dạng bản phác thảo vẽ tay](docs/media/readme/feature-wireframe.png)

Các màn hình AI vẽ bằng ký tự hiển thị thành bản phác thảo vẽ tay. Nhấn **ASCII** để xem văn bản.

## Tìm kiếm

![Trang tìm kiếm với các kết quả trong nội dung cho từ khóa "check in" ở nhiều tệp](docs/media/readme/feature-search.png)

Gõ vào ô tìm kiếm ở trên cùng rồi nhấn **Enter**. Trang tìm kiếm hiển thị mọi kết quả trong mục đánh dấu, thư mục, tệp, tiêu đề và nội dung. Mỗi kết quả nội dung cho biết nó nằm dưới tiêu đề nào.

Tìm kiếm đọc các đặc tả và tệp dữ liệu. Bật **All files** để tìm cả mã nguồn. Để tìm trong một thư mục, nhấn chuột phải vào nó và chọn **Search in This Folder**.

## Đánh dấu để mở lại

![Mục Bookmarks dưới danh sách tệp, và đặc tả mở đúng phần đã đánh dấu](docs/media/readme/feature-bookmarks.png)

Nhấn biểu tượng đánh dấu trong ô tìm kiếm để lưu một đặc tả, hoặc một phần của nó. Xếp các mục đánh dấu vào thư mục, ví dụ mỗi bản phát hành một thư mục.

## Làm việc với hai thư mục cạnh nhau

![Danh sách tệp ở chế độ chia đôi, và câu hỏi cập nhật liên kết trước khi một đặc tả được di chuyển](docs/media/readme/feature-split.png)

Nhấn chuột phải vào một thư mục và chọn **Open in Split View**. Bạn có thể so sánh hai thư mục hoặc kéo đặc tả từ bên này sang bên kia. Khi bạn di chuyển hoặc đổi tên một đặc tả, liên kết đến nó trong đặc tả khác được cập nhật. Bạn thấy tệp nào sẽ thay đổi trước khi có gì di chuyển.

Để đưa tệp từ máy tính vào, hãy sao chép tệp, nhấn vào một thư mục trong danh sách, rồi bấm **Ctrl+V** (**Cmd+V** trên Mac). Bạn cũng có thể kéo thả. Trong VS Code, giữ **Shift** khi thả.

## Chỉnh sửa như một tài liệu

![Một bảng trong trình xem với menu cột đang mở, và nút Save sau khi sửa](docs/media/readme/feature-edit.png)

Nhấn vào bất kỳ đâu và gõ. Thêm tiêu đề, danh sách, khối ghi chú, hộp kiểm, liên kết và mã từ thanh công cụ. Văn bản, bảng và hình ảnh dán từ Word, Excel hoặc trang web được chuyển thành Markdown gọn gàng.

Bảng hoạt động như bảng tính. Bạn có thể di chuyển và đổi kích thước hàng và cột, cố định các cột đầu, sao chép dưới dạng CSV hoặc Markdown, và mở bảng toàn màn hình.

Khi lưu, chỉ những dòng bạn đã sửa được thay đổi. Nếu lỡ hủy các chỉnh sửa, bạn có vài giây để nhấn **Undo** và lấy lại.

## Xem lịch sử của một đặc tả

![Một phiên bản được chọn trong History, giá trị cũ và mới được đánh dấu trong bảng, kèm nút khôi phục phiên bản](docs/media/readme/feature-history.png)

Mở thanh bên phải và xem mục **File info → History**. Chọn một phiên bản để xem thay đổi của nó. **Restore this version** đưa văn bản cũ trở lại dưới dạng một chỉnh sửa chưa lưu để bạn kiểm tra trước.

Lịch sử cần thư mục được quản lý bằng Git. Nếu chưa có, nhấn chuột phải vào thư mục và chọn **Show More → Turn on Version History**.

## Theo dõi đặc tả được liên kết

![Thẻ References liệt kê đặc tả có liên kết đến đặc tả đang mở](docs/media/readme/feature-references.png)

Thẻ **References** hiển thị các đặc tả có liên kết đến đặc tả đang mở. Nhấn vào một liên kết trong đặc tả để đọc đặc tả kia trong khung xem trước phủ lên trang. Đóng lại để tiếp tục ở vị trí cũ, hoặc chọn **Open in Tab**.

## Ngoài ra còn có

- **Xem lại thay đổi của AI (Beta).** Mở **⋯ → Settings** và đặt **Outside change highlights** thành **On**. Thay đổi của trợ lý AI hoặc đồng nghiệp sẽ được đánh dấu. Bạn chấp nhận hoặc từ chối từng thay đổi. Các tệp đến qua Git không được liệt kê.
- **Bình luận trong tệp.** Bình luận trên một câu, một hàng bảng hoặc một phần. Bình luận được lưu trong đặc tả, nên đi cùng đặc tả.
- **Commit & Push.** Thẻ **Changes** hiển thị các tệp chưa commit. Nhấn **Commit & Push** để gửi cho cả nhóm, hoặc hủy những thay đổi không cần.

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

Các ảnh trong README được tạo bằng `node scripts/demo-video/capture-readme-shots.mjs <name>` (cách cài đặt: [scripts/demo-video](scripts/demo-video/README.md)).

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
