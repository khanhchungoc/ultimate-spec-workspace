# Ultimate Spec Explorer

**Ngôn ngữ:** [English](README.md) · Tiếng Việt

**Được tạo bởi BA, dành cho BA**

Đọc, sửa và rà soát đặc tả Markdown ngay trong trình soạn thảo, cạnh khung chat AI. Tệp của bạn vẫn là Markdown thuần.

[Cài đặt cho VS Code](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [Dùng thử trên trình duyệt](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [Mở demo với đặc tả mẫu](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

[![Phát video giới thiệu sản phẩm](docs/media/product-demo-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#product-demo)

## Bắt đầu

[![Phát video: cách bắt đầu](docs/media/getting-started-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#getting-started)

1. Cài tiện ích từ kho của [VS Code](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser), Cursor, Kiro hoặc Antigravity. Ba trình soạn thảo sau dùng Open VSX.
2. Mở thư mục chứa đặc tả.
3. Mở Spec Explorer bằng một trong các nút:
   - Biểu tượng **Ultimate Spec Explorer** ở thanh ngoài cùng bên trái hiện danh sách tệp.
   - Nút **Spec Browser** ở thanh dưới cùng mở tệp đang xem hoặc **Home**.
   - Biểu tượng **Ultimate Spec Explorer** ở góc trên bên phải của tab tệp mở tệp đó.
4. Chọn một đặc tả, hoặc bắt đầu từ **Home**. Home có tìm kiếm, story map, đặc tả vừa đổi, tệp gần đây và mục đánh dấu.

Tệp Markdown tự mở tại đây. Để xem văn bản thô, chọn **⋯ → View raw**.

## Bảng và danh sách đặc tả

![Bảng epic với các cột Open, In progress và Closed cho BMAD Method, bên dưới là các bảng nhỏ của AWS AI-DLC, Spec Kit và Kiro](docs/media/readme/feature-board.png)

Mục **Specs** hiện epic, feature và user story dạng cây. Bảng đọc tệp Markdown và không bao giờ sửa chúng.

- Nhấn vào một epic để xem story trên bảng, hoặc chọn thẻ **List** để xem theo hàng, kèm trạng thái, độ ưu tiên và tiến độ.
- Nhấn vào một thẻ để đọc story ngay trên bảng. Nhấn **Open** để mở toàn trang.
- Nhấn nút **pin** để giữ epic ở đầu. Cả nhóm không thấy mục ghim của bạn.
- Trong tiện ích của trình soạn thảo, bảng, danh sách và trang đặc tả hiện trạng thái hiện tại của ticket Jira hoặc Azure DevOps được gắn. Cần cùng công cụ dòng lệnh như phần bình luận.

Bảng đọc được các framework sau. Mỗi demo chạy trên trình duyệt. Bạn có thể sửa demo, tải lại trang để về bản gốc.

| Framework | Demo | Nội dung |
|---|---|---|
| Thư mục specs (mặc định) | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/) | Epic, story, wireframe, sơ đồ |
| BMAD Method | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/bmad/) | BMAD 7 initiative, epic, story và story lên kế hoạch từ `tickets.toml` |
| OpenSpec | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/openspec/) | Change kèm task, lưu trữ |
| Spec Kit | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/spec-kit/) | Thư mục tính năng, story, task |
| Kiro | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/kiro/) | Yêu cầu, thiết kế và task trong `.kiro/specs` |
| AWS AI-DLC | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/ai-dlc/) | Intent, unit of work, story |
| Superpowers | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/superpowers/) | Thiết kế, kế hoạch triển khai |
| GSD | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/gsd/) | Phase và plan trong `.planning` |
| Backlog.md | [Mở demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/backlog-md/) | Milestone, task, subtask |

## Story map

![Trang Home có bản đồ story: mỗi epic một hàng, mỗi story một ô](docs/media/readme/feature-story-map.png)

Story map trên **Home** cho bạn thấy tình trạng công việc trước khi mở tệp.

## Cột thư mục

![Một đặc tả mở cạnh khung chat AI, thanh tệp bên trái đã đóng. Các cột thư mục mở ra từ đường dẫn ở trên cùng và kết thúc bằng các tiêu đề của tệp](docs/media/readme/feature-folder-columns.png)

Bạn không cần thanh bên trái. Nhờ đó có thêm chỗ để chia đôi màn hình với khung chat AI.

- Nhấn vào đường dẫn ở trên cùng để mở thư mục dạng cột, tới tận tiêu đề của tệp.
- Bấm `Ctrl+L` để tìm trong thư mục đang chọn.
- Kéo tệp hoặc thư mục vào thư mục khác để di chuyển.

## Cite to AI

![Một câu và một hàng bảng được chọn trong đặc tả, và khung chat AI đã dán tên tệp, số dòng và ghi chú](docs/media/readme/feature-cite.png)

Bật **Cite to AI**, chọn văn bản, hàng bảng hoặc hình ảnh, rồi viết ghi chú. Sau đó dán vào khung chat AI. AI nhận được tệp, đúng các dòng và ghi chú của bạn.

- Với hình ảnh hoặc sơ đồ, hãy kéo một khung.
- Với cả tệp hoặc thư mục, thêm ghi chú từ danh sách tệp.

## Xem trước Word, Excel và PDF

![Tài liệu Word, tệp PDF và trang tính Excel hiển thị trong Spec Explorer](docs/media/readme/feature-previews.png)

Đọc tệp Word, Excel và PDF cạnh đặc tả. Bạn có thể thêm ghi chú **Cite to AI** cho cả tệp từ danh sách tệp.

## Bình luận Jira và Azure DevOps

![Thẻ Comments cạnh đặc tả, với bình luận của ticket từ Jira và từ Azure DevOps](docs/media/readme/feature-tickets.png)

Đọc bình luận của ticket gắn với đặc tả ở cuối đặc tả và trong thẻ **Comments**. Bạn cần tiện ích trong trình soạn thảo và một công cụ dòng lệnh. Cách cài đặt nằm ở phần "Chi tiết và thiết lập đặc biệt" bên dưới.

- Lần đầu, chọn Jira hoặc Azure DevOps.
- Thêm bình luận và trả lời.
- Gửi một bình luận cho AI bằng **Cite to AI**.

## Trình xem Given / When / Then

![Các bước Given, When, Then có màu kèm bảng Examples, và hai kịch bản đó ở dạng bảng](docs/media/readme/feature-gherkin.png)

Nhấn **Table** để xem và sửa mỗi kịch bản trên một hàng, kèm bảng **Examples**. Tệp giữ định dạng gốc.

## Sơ đồ Mermaid

![Sơ đồ luồng có làn bơi với một bước đang được bấm và các đường nối của nó được tô nổi, bên dưới là sơ đồ mô hình dữ liệu](docs/media/readme/feature-mermaid.png)

Văn bản Mermaid hiện thành sơ đồ luồng, tuần tự, trạng thái, mô hình dữ liệu, use case, C4 hoặc Gantt. Nhóm trong sơ đồ luồng hiện thành làn bơi (swimlane).

- Ở dòng mới, gõ `/` và chọn **Diagram** để mở trình soạn toàn màn hình. Nhấn **Done** để lưu.
- Bấm vào sơ đồ để di chuyển và phóng to. Kéo thanh nắm bên dưới để đổi chiều cao.
- Mở toàn màn hình, hoặc nhấn **Edit**. Trong sơ đồ luồng, bấm vào một bước để lần theo đường nối.

Sơ đồ và trang HTML hiển thị như trong trình duyệt.

## Wireframe bằng ký tự

![Một màn hình viết bằng ký tự, và chính màn hình đó ở dạng bản phác thảo vẽ tay](docs/media/readme/feature-wireframe.png)

Màn hình AI vẽ bằng ký tự hiện thành bản phác thảo. Nhấn **ASCII** để xem văn bản.

## Tìm kiếm

![Trang tìm kiếm với các kết quả trong nội dung cho từ khóa "check in" ở nhiều tệp](docs/media/readme/feature-search.png)

Gõ vào ô tìm kiếm ở trên cùng rồi bấm `Enter`. Kết quả gồm mục đánh dấu, thư mục, tệp, tiêu đề và nội dung. Mỗi kết quả trong nội dung có kèm tiêu đề của phần đó.

Để tìm trong một thư mục, nhấn chuột phải vào thư mục đó và chọn **Search in This Folder**.

## Đánh dấu

![Mục Bookmarks dưới danh sách tệp, và đặc tả mở đúng phần đã đánh dấu](docs/media/readme/feature-bookmarks.png)

Nhấn biểu tượng đánh dấu trong ô tìm kiếm để lưu một đặc tả hoặc một phần. Bạn có thể xếp mục đánh dấu vào thư mục.

## Danh sách tệp chia đôi

![Danh sách tệp ở chế độ chia đôi, và câu hỏi cập nhật liên kết trước khi một đặc tả được di chuyển](docs/media/readme/feature-split.png)

Nhấn chuột phải vào một thư mục và chọn **Open in Split View** để so sánh hai thư mục.

- Kéo đặc tả từ thư mục này sang thư mục kia.
- Khi di chuyển hoặc đổi tên đặc tả, liên kết trong đặc tả khác được cập nhật. Bạn xem trước các tệp bị ảnh hưởng.

## Trình soạn Markdown

![Một bảng trong trình xem với menu cột đang mở, và nút Save sau khi sửa](docs/media/readme/feature-edit.png)

Nhấn vào bất kỳ đâu và gõ. Khi lưu, chỉ những dòng bạn sửa thay đổi.

- Thêm tiêu đề, danh sách, khối ghi chú, hộp kiểm, liên kết và mã từ thanh công cụ. Nội dung dán từ Word, Excel hoặc web thành Markdown.
- Di chuyển và đổi cỡ hàng, cột, cố định cột, sao chép dạng CSV hoặc Markdown, hoặc mở toàn màn hình.
- Nếu lỡ hủy chỉnh sửa, nhấn **Undo** trong vài giây.

## Lịch sử phiên bản

![Một phiên bản được chọn trong History, giá trị cũ và mới được đánh dấu trong bảng, kèm nút khôi phục phiên bản](docs/media/readme/feature-history.png)

Nếu thư mục nằm trong Git, bạn xem được các phiên bản trước của đặc tả.

- Mở thanh bên phải, chọn một phiên bản trong **File info → History** để xem thay đổi.
- Nhấn **Restore this version** để lấy lại văn bản cũ dạng chỉnh sửa chưa lưu cho bạn kiểm tra.

## Đặc tả được liên kết

![Thẻ References liệt kê đặc tả có liên kết đến đặc tả đang mở](docs/media/readme/feature-references.png)

Thẻ **References** hiện các đặc tả liên kết đến đặc tả đang mở. Nhấn vào liên kết trong đặc tả để xem trước đặc tả kia, hoặc chọn **Open in Tab**.

## Ngoài ra còn có

- Xem lại thay đổi của AI (Beta): chấp nhận hoặc từ chối từng thay đổi được đánh dấu của AI hoặc đồng nghiệp.
- Bình luận trên câu, hàng bảng hoặc một phần. Bình luận nằm trong tệp đặc tả.
- **Commit & Push** trong thẻ **Changes** gửi tệp chưa commit cho cả nhóm, hoặc bạn hủy thay đổi.

## Hai cách sử dụng

| | VS Code, Cursor, Kiro hoặc Antigravity | Trình duyệt |
|---|---|---|
| Dùng cho | Làm việc hằng ngày cạnh chat AI | Xem nhanh, không cần cài |
| Tệp | Thư mục đang mở trong trình soạn thảo | Thư mục bạn chọn trong Chrome hoặc Edge trên máy tính |
| Lịch sử phiên bản, Commit & Push | Có | Không |
| Quyền riêng tư | Tệp ở lại trong thư mục của bạn | Tệp ở lại trên máy tính. Không tải lên gì cả |

Cả hai đều có bảng và tự cập nhật liên kết khi bạn di chuyển tệp. Với bản trình duyệt, mở [ứng dụng web](https://khanhchungoc.github.io/ultimate-spec-workspace/) và chọn thư mục.

<details>
<summary>Chi tiết và thiết lập đặc biệt</summary>

Tệp và liên kết:

- Nếu Spec Explorer không hiển thị được tệp đang mở (ví dụ mã nguồn), nút ở thanh dưới và biểu tượng trên tab sẽ mở **Home**.
- Liên kết đến một dòng, ví dụ `spec.md#L70` trong chat AI, mở đúng dòng đó. Muốn dùng trình soạn văn bản, tắt thiết lập `baSpecBrowser.openLineLinksInViewer`.
- Để thêm tệp từ máy tính, sao chép tệp, nhấn vào thư mục rồi bấm `Ctrl+V` (`Cmd+V` trên Mac). Bạn cũng có thể kéo thả. Trong VS Code, giữ `Shift` khi thả.
- Xem trước khác: `.mmd`, `.mermaid`, HTML, hình ảnh, `.pptx`, CSV, TSV, `.eml`, `.msg`, văn bản, log, JSON, `.jsonl`, `.ndjson`, `.jsonc`, YAML, TOML, INI, XML, `.feature` và SQL. Tệp khác mở bằng trình xem thông thường.

Bảng và tìm kiếm:

- Tìm trên bảng theo tên, hoặc sắp theo **Last updated**. Trong menu **…**, chọn **Columns…** để chọn cột cho từng trạng thái, chỉ cho riêng bạn.
- Tệp sau liên kết tượng trưng (symbolic link) chỉ hiện một lần. Bảng không đọc thư mục liên kết ngoài workspace cho đến khi bạn cho phép.
- Tiện ích cũng tìm đặc tả sau khi khởi động. Thanh trạng thái hiện số tìm được.
- Nhấn nút cạnh ô tìm kiếm để giữ các cột thư mục mở phía trên đặc tả.
- Tìm kiếm đọc đặc tả và tệp dữ liệu. Để tìm cả mã nguồn, bật **All files**.

Jira và Azure DevOps:

- Azure DevOps cần Azure CLI (`az`) kèm phần mở rộng `azure-devops`. Đăng nhập bằng `az login`.
- Jira cần Atlassian TWG CLI (`twg`). Đăng nhập bằng `twg login`.
- Spec Explorer tìm ticket từ liên kết hoặc mã số trong đặc tả. Nếu không thấy, dán liên kết một lần. Sau đó nó học cách bạn ghi tên ticket.
- Mỗi trả lời đính kèm tối đa 4 ảnh, mỗi ảnh tối đa 5 MB. Một số trang Jira chặn tải ảnh.

Lịch sử, sơ đồ và xem lại thay đổi:

- Nếu thư mục chưa có Git, nhấn chuột phải và chọn **Show More → Turn on Version History**.
- Để giúp AI vẽ sơ đồ HTML, chạy **Ultimate Spec Explorer: Install Ultimate Diagram Skill** từ Command Palette.
- Để xem lại thay đổi của AI, chọn **⋯ → Settings** và đặt **Outside change highlights** thành **On**. Danh sách không gồm tệp đến qua Git.

</details>

## Yêu cầu

VS Code 1.85 trở lên, hoặc Cursor, Kiro hay Antigravity bản gần đây.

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

Mã dùng chung nằm trong `packages/ui-core`. Tiện ích và ứng dụng web là adapter mỏng.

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
