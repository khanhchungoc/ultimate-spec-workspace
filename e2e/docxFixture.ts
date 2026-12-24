import JSZip from 'jszip';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  `xmlns:r="${REL}" ` +
  'xmlns:v="urn:schemas-microsoft-com:vml" ' +
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A Windows metafile with one rectangle. */
function emf(): Uint8Array {
  const records = [
    [1, 108, 0, 0, 99, 99, 0, 0, 2646, 2646, 0x464d4520, 0x10000, 108 + 24 + 20, 3, 1, 0, 0, 0, 1000, 1000, 265, 265, 0, 0, 0, 265000, 265000],
    [43, 24, 10, 10, 90, 90],
    [14, 20, 0, 16, 20],
  ];
  return new Uint8Array(Int32Array.from(records.flat()).buffer);
}

const run = (content: string) => `<w:r>${content}</w:r>`;
const text = (value: string) => `<w:t xml:space="preserve">${value}</w:t>`;
const paragraph = (content: string, props = '') => `<w:p><w:pPr>${props}</w:pPr>${content}</w:p>`;
const picture = (id: string) =>
  run(
    '<w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><a:graphic><a:graphicData uri="x"><pic:pic>' +
      `<pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill>` +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="635000"/></a:xfrm></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>'
  );
const field = (name: string) =>
  run('<w:fldChar w:fldCharType="begin"/>') +
  run(`<w:instrText> ${name} </w:instrText>`) +
  run('<w:fldChar w:fldCharType="separate"/>') +
  run(text('9')) +
  run('<w:fldChar w:fldCharType="end"/>');
const section = (size: string, extra = '') =>
  `<w:sectPr>${extra}<w:pgSz ${size}/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440" w:header="720" w:footer="720"/></w:sectPr>`;

/** A small Word file with the parts that a plain text preview loses. Returns it as base64. */
export async function buildDocx(): Promise<string> {
  const zip = new JSZip();
  const relationships = (items: Array<[id: string, type: string, target: string, external?: boolean]>) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    items
      .map(([id, type, target, external]) =>
        `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`)
      .join('') +
    '</Relationships>';

  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
      '<Default Extension="emf" ContentType="image/x-emf"/><Default Extension="tiff" ContentType="image/tiff"/></Types>'
  );
  zip.file('_rels/.rels', relationships([['r1', 'officeDocument', 'word/document.xml']]));
  zip.file(
    'word/_rels/document.xml.rels',
    relationships([
      ['png', 'image', 'media/a.png'],
      ['emf', 'image', 'media/b.emf'],
      ['tiff', 'image', 'media/c.tiff'],
      ['header', 'header', 'header1.xml'],
      ['styles', 'styles', 'styles.xml'],
      ['good', 'hyperlink', 'https://example.com/', true],
      ['bad', 'hyperlink', 'javascript:alert(1)', true],
    ])
  );
  zip.file('word/media/a.png', PNG, { base64: true });
  zip.file('word/media/b.emf', emf());
  zip.file('word/media/c.tiff', Uint8Array.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]));
  // The tab stop at the right margin is on the style, as in Word.
  zip.file(
    'word/styles.xml',
    `<w:styles ${NS}><w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/>` +
      '<w:pPr><w:tabs><w:tab w:val="right" w:pos="9026"/></w:tabs></w:pPr></w:style></w:styles>'
  );
  zip.file(
    'word/header1.xml',
    `<w:hdr ${NS}>${paragraph(
      run(text('SRS') + '<w:tab/>' + text('Page ')) + field('PAGE') + run(text(' of ')) + field('NUMPAGES'),
      '<w:pStyle w:val="Header"/>'
    )}</w:hdr>`
  );
  const shape = (left: number) =>
    `<v:shape style="position:absolute;left:${left};top:0;width:400;height:1000"><v:imagedata r:id="png"/></v:shape>`;
  const group =
    '<mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing/></mc:Choice><mc:Fallback><w:pict>' +
    `<v:group style="width:200pt;height:50pt" coordsize="1000,1000">${shape(0)}${shape(600)}</v:group>` +
    '</w:pict></mc:Fallback></mc:AlternateContent>';
  const embedded = '<w:object><v:shape style="width:100pt;height:50pt"><v:imagedata r:id="emf"/></v:shape></w:object>';
  const textBox =
    '<w:pict><v:shape style="width:200pt;height:40pt"><v:textbox><w:txbxContent>' +
    `${paragraph(run(text('Boxed note')))}</w:txbxContent></v:textbox></v:shape></w:pict>`;
  const link = (id: string) => `<w:hyperlink r:id="${id}">${run(text(id))}</w:hyperlink>`;
  zip.file(
    'word/document.xml',
    `<w:document ${NS}><w:body>` +
      paragraph(run(text('First page'))) +
      // Word often splits a word into runs.
      paragraph(run(text('Pass')) + run(text('word rules'))) +
      paragraph(run(textBox)) +
      paragraph(run('<w:br w:type="page"/>')) +
      paragraph(run('<w:lastRenderedPageBreak/>' + text('Pictures'))) +
      paragraph(picture('png') + picture('emf') + picture('tiff')) +
      paragraph(run(embedded)) +
      paragraph(run(group)) +
      paragraph('', section('w:w="11906" w:h="16838"', '<w:headerReference w:type="default" r:id="header"/>')) +
      paragraph(run(text('Links: ')) + link('good') + link('bad')) +
      section('w:w="16838" w:h="11906" w:orient="landscape"') +
      '</w:body></w:document>'
  );
  return zip.generateAsync({ type: 'base64' });
}
