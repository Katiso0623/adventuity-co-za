/*
 * docx.js - minimal Office Open XML (.docx) writer with no dependencies.
 * Supports paragraphs (runs with bold/italic/size/colour), headings,
 * tables (widths, borders, shading, merged cells), PNG images, page
 * header/footer text and A4 page setup.  Output: Uint8Array (zip).
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- zip (store)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  const enc = new TextEncoder();
  function zip(files) {
    // files: [{name, data: Uint8Array|string}]
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, p) => a + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const total = all.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of all) { out.set(p, o); o += p.length; }
    return out;
  }

  // ---------------------------------------------------------------- XML helpers
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const TW = (mm) => Math.round(mm * 56.6929);          // mm -> twips
  const EMU = (mm) => Math.round(mm * 36000);           // mm -> EMU

  class Doc {
    constructor(opts = {}) {
      this.body = [];
      this.images = [];
      this.font = opts.font || 'Arial';
      this.size = opts.size || 10;          // pt
      this.header = opts.header || '';
      this.footer = opts.footer || '';
      this.margins = opts.margins || { top: 18, bottom: 18, left: 18, right: 18 }; // mm
      this.pageW = 210; this.pageH = 297;
    }
    get textWidth() { return this.pageW - this.margins.left - this.margins.right; }

    run(text, o = {}) {
      const rpr = []; // schema order: rFonts, b, i, color, sz, szCs, u, shd
      if (o.font) rpr.push(`<w:rFonts w:ascii="${esc(o.font)}" w:hAnsi="${esc(o.font)}" w:cs="${esc(o.font)}"/>`);
      if (o.bold) rpr.push('<w:b/>');
      if (o.italic) rpr.push('<w:i/>');
      if (o.color) rpr.push(`<w:color w:val="${o.color.replace('#', '')}"/>`);
      if (o.size) rpr.push(`<w:sz w:val="${Math.round(o.size * 2)}"/><w:szCs w:val="${Math.round(o.size * 2)}"/>`);
      if (o.underline) rpr.push('<w:u w:val="single"/>');
      if (o.highlight) rpr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${o.highlight.replace('#', '')}"/>`);
      const lines = String(text === null || text === undefined ? '' : text).split('\n');
      return lines.map((ln, i) => `<w:r>${rpr.length ? '<w:rPr>' + rpr.join('') + '</w:rPr>' : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(ln)}</w:t></w:r>`).join('');
    }
    /** paragraph: content = string | [ [text, runOpts], ... ] */
    para(content, o = {}) {
      const runs = Array.isArray(content) ? content.map(c => Array.isArray(c) ? this.run(c[0], c[1] || {}) : this.run(c, o)).join('') : this.run(content, o);
      const ppr = [];
      if (o.style) ppr.push(`<w:pStyle w:val="${o.style}"/>`);
      if (o.keepNext) ppr.push('<w:keepNext/>');
      if (o.pageBreakBefore) ppr.push('<w:pageBreakBefore/>');
      ppr.push(`<w:spacing w:before="${Math.round((o.before ?? 0) * 20)}" w:after="${Math.round((o.after ?? 4) * 20)}"${o.line ? ` w:line="${Math.round(o.line * 240)}" w:lineRule="auto"` : ''}/>`);
      if (o.indent) ppr.push(`<w:ind w:left="${TW(o.indent)}"/>`);
      if (o.align) ppr.push(`<w:jc w:val="${o.align === 'center' ? 'center' : o.align === 'right' ? 'right' : o.align === 'justify' ? 'both' : 'left'}"/>`);
      return `<w:p><w:pPr>${ppr.join('')}</w:pPr>${runs}</w:p>`;
    }
    add(xml) { this.body.push(xml); return this; }
    p(content, o) { return this.add(this.para(content, o)); }
    h(text, level = 1) {
      const sizes = { 1: 14, 2: 11.5, 3: 10.5 };
      return this.p(text, { bold: true, size: sizes[level] || 11, before: level === 1 ? 6 : 8, after: 4, keepNext: true, color: '1A2B33' });
    }
    pageBreak() { return this.add('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'); }

    /**
     * table(rows, {widths (mm), borders, header})
     * row: array of cells; cell: string | {text|runs|paras, bold, fill, span, align, size, color, vmerge}
     */
    table(rows, o = {}) {
      const widths = o.widths || rows[0].map(() => this.textWidth / rows[0].length);
      const totalW = widths.reduce((a, b) => a + b, 0);
      const bc = (o.borderColor || '808080').replace('#', '');
      const bsz = o.borderSize || 4;
      const borders = o.borders === false ? '' :
        `<w:tblBorders><w:top w:val="single" w:sz="${bsz}" w:color="${bc}"/><w:left w:val="single" w:sz="${bsz}" w:color="${bc}"/><w:bottom w:val="single" w:sz="${bsz}" w:color="${bc}"/><w:right w:val="single" w:sz="${bsz}" w:color="${bc}"/><w:insideH w:val="single" w:sz="${bsz}" w:color="${bc}"/><w:insideV w:val="single" w:sz="${bsz}" w:color="${bc}"/></w:tblBorders>`;
      let xml = `<w:tbl><w:tblPr><w:tblW w:w="${TW(totalW)}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="30" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>`;
      for (const w of widths) xml += `<w:gridCol w:w="${TW(w)}"/>`;
      xml += '</w:tblGrid>';
      rows.forEach((row, ri) => {
        xml += `<w:tr>${ri === 0 && o.header ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}`;
        let col = 0;
        for (const cell0 of row) {
          const cell = (typeof cell0 === 'object' && cell0 !== null && !Array.isArray(cell0)) ? cell0 : { text: cell0 };
          const span = cell.span || 1;
          const w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
          col += span;
          const tcpr = [`<w:tcW w:w="${TW(w)}" w:type="dxa"/>`];
          if (span > 1) tcpr.push(`<w:gridSpan w:val="${span}"/>`);
          if (cell.vmerge === 'restart') tcpr.push('<w:vMerge w:val="restart"/>');
          else if (cell.vmerge === 'continue') tcpr.push('<w:vMerge/>');
          if (cell.topBorder) tcpr.push(`<w:tcBorders><w:top w:val="single" w:sz="${bsz}" w:color="333333"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>`);
          else if (cell.noBorder) tcpr.push('<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>');
          else if (o.borders === false) { // borderless layout table: box this cell (form value fields)
            const cb = (cell.borderColor || o.cellBorderColor || '333333').replace('#', '');
            tcpr.push(`<w:tcBorders><w:top w:val="single" w:sz="${bsz}" w:color="${cb}"/><w:left w:val="single" w:sz="${bsz}" w:color="${cb}"/><w:bottom w:val="single" w:sz="${bsz}" w:color="${cb}"/><w:right w:val="single" w:sz="${bsz}" w:color="${cb}"/></w:tcBorders>`);
          }
          if (cell.fill) tcpr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill.replace('#', '')}"/>`); // after tcBorders (schema order)
          tcpr.push(`<w:vAlign w:val="${cell.valign || 'center'}"/>`);
          let content;
          const ro = { bold: cell.bold, italic: cell.italic, size: cell.size || o.size, color: cell.color };
          const po = { align: cell.align, after: 0, before: 0 };
          if (cell.image) content = this.para('', po).replace('</w:p>', this.imageRun(cell.image) + '</w:p>');
          else if (cell.paras) content = cell.paras.map(pp => this.para(pp.content ?? pp.text, Object.assign({}, ro, po, pp))).join('');
          else if (cell.runs) content = this.para(cell.runs, po);
          else content = this.para([[cell.text === undefined ? '' : cell.text, ro]], po);
          xml += `<w:tc><w:tcPr>${tcpr.join('')}</w:tcPr>${content}</w:tc>`;
        }
        xml += '</w:tr>';
      });
      xml += '</w:tbl>';
      this.add(xml);
      return this.p('', { after: o.after ?? 4 });
    }

    /** register a PNG (Uint8Array) and return an inline image run */
    image(png, widthMm, heightMm, o = {}) {
      const img = { png, w: widthMm, h: heightMm };
      this.images.push(img);
      img.rid = 'rIdImg' + this.images.length;
      img.n = this.images.length;
      const xml = this.para('', { align: o.align || 'center', after: o.after ?? 4 }).replace('</w:p>', this.imageRun(img) + '</w:p>');
      this.add(xml);
      return img;
    }
    imageRef(png, widthMm, heightMm) {
      const img = { png, w: widthMm, h: heightMm };
      this.images.push(img);
      img.rid = 'rIdImg' + this.images.length;
      img.n = this.images.length;
      return img;
    }
    imageRun(img) {
      const cx = EMU(img.w), cy = EMU(img.h);
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${img.n}" name="Picture ${img.n}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${img.n}" name="image${img.n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${img.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }

    build() {
      const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
      const m = this.margins;
      const sect = `<w:sectPr>${this.header ? '<w:headerReference w:type="default" r:id="rIdHdr"/>' : ''}${this.footer ? '<w:footerReference w:type="default" r:id="rIdFtr"/>' : ''}<w:pgSz w:w="${TW(this.pageW)}" w:h="${TW(this.pageH)}"/><w:pgMar w:top="${TW(m.top)}" w:right="${TW(m.right)}" w:bottom="${TW(m.bottom)}" w:left="${TW(m.left)}" w:header="${TW(8)}" w:footer="${TW(8)}" w:gutter="0"/></w:sectPr>`;
      const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${this.body.join('')}${sect}</w:body></w:document>`;
      const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${esc(this.font)}" w:hAnsi="${esc(this.font)}" w:cs="${esc(this.font)}" w:eastAsia="${esc(this.font)}"/><w:sz w:val="${this.size * 2}"/><w:szCs w:val="${this.size * 2}"/><w:lang w:val="en-ZA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="252" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
      const hf = (tag, text) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${tag} ${NS}>${this.para([[text, { size: 8, color: '555555' }]], { align: tag === 'ftr' ? 'right' : 'left', after: 0 })}</w:${tag}>`;
      const ftrXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:jc w:val="right"/><w:spacing w:after="0"/></w:pPr>${this.run(this.footer + '   Page ', { size: 8, color: '555555' })}<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="555555"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="555555"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="555555"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="555555"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="555555"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
      let rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';
      if (this.header) rels += '<Relationship Id="rIdHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>';
      if (this.footer) rels += '<Relationship Id="rIdFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>';
      for (const img of this.images) rels += `<Relationship Id="${img.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${img.n}.png"/>`;
      rels += '</Relationships>';
      const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${this.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${this.footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
      const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
      const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
      const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(this.title || 'Capacity analysis response')}</dc:title><dc:creator>${esc(this.author || '')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`;
      const files = [
        { name: '[Content_Types].xml', data: ct },
        { name: '_rels/.rels', data: rootRels },
        { name: 'docProps/core.xml', data: core },
        { name: 'word/document.xml', data: document },
        { name: 'word/styles.xml', data: styles },
        { name: 'word/_rels/document.xml.rels', data: rels }
      ];
      if (this.header) files.push({ name: 'word/header1.xml', data: hf('hdr', this.header) });
      if (this.footer) files.push({ name: 'word/footer1.xml', data: ftrXml });
      for (const img of this.images) files.push({ name: `word/media/image${img.n}.png`, data: img.png });
      return zip(files);
    }
  }

  const api = { Doc, zip, crc32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Docx = api;
})(typeof self !== 'undefined' ? self : this);
