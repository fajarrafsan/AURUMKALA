/** Menyusun daftar harga menjadi berkas .xlsx tanpa pustaka tambahan. */
(function (globalScope) {
    'use strict';

    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
    const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

    /** Urutan ini sama dengan urutan <xf> di cellXfs. */
    const STYLE = Object.freeze({
        normal: 0, title: 1, note: 2, warning: 3, headLeft: 4, headRight: 5,
        weight: 6, price: 7, amount: 8, missing: 9, label: 10, link: 11, section: 12, detail: 13
    });

    const STYLES = `${XML}<styleSheet xmlns="${MAIN}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>
<fonts count="8">
<font><sz val="11"/><color rgb="FF0F1B2D"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="18"/><color rgb="FF0F1B2D"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="11"/><color rgb="FF5B6577"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF9A4B00"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF0F1B2D"/><name val="Calibri"/><family val="2"/></font>
<font><u/><sz val="11"/><color rgb="FF8A6411"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="12"/><color rgb="FF0F1B2D"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0F1B2D"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF4E5"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FFE7E3DA"/></bottom><diagonal/></border>
<border><left/><right/><top/><bottom style="medium"><color rgb="FFD4A537"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="14">
${[
        [0, 0, 0, 0, 'vertical="bottom"'],
        [0, 1, 0, 0, 'vertical="center"'],
        [0, 2, 0, 0, 'vertical="center"'],
        [0, 3, 3, 0, 'horizontal="left" vertical="center" indent="1"'],
        [0, 4, 2, 2, 'horizontal="left" vertical="center" indent="1"'],
        [0, 4, 2, 2, 'horizontal="right" vertical="center" indent="1"'],
        [0, 5, 0, 1, 'horizontal="left" vertical="center" indent="1"'],
        [164, 5, 0, 1, 'horizontal="right" vertical="center" indent="1"'],
        [164, 0, 0, 1, 'horizontal="right" vertical="center" indent="1"'],
        [0, 2, 0, 1, 'horizontal="right" vertical="center" indent="1"'],
        [0, 2, 0, 0, 'horizontal="left" vertical="center" indent="1"'],
        [0, 6, 0, 0, 'vertical="center"'],
        [0, 7, 0, 0, 'horizontal="left" vertical="center" indent="1"'],
        [0, 0, 0, 0, 'vertical="center"']
    ].map(([format, font, fill, border, alignment]) => `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${alignment}/></xf>`).join('\n')}
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

    function escapeXml(value) {
        return String(value ?? '')
            // Karakter kontrol tidak sah di XML dan membuat Excel menolak berkasnya.
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    const text = (value, style) => ({ value: String(value ?? ''), style });
    const number = (value, style, formula) => ({ value, style, formula });

    function cellXml(cell, reference) {
        if (!cell) return '';
        if (typeof cell.value !== 'number') {
            return cell.value === ''
                ? `<c r="${reference}" s="${cell.style}"/>`
                : `<c r="${reference}" s="${cell.style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell.value)}</t></is></c>`;
        }
        return `<c r="${reference}" s="${cell.style}">${cell.formula ? `<f>${cell.formula}</f>` : ''}<v>${cell.value}</v></c>`;
    }

    /**
     * @param {object} sheet
     * @param {string} sheet.name nama lembar
     * @param {string} sheet.title judul besar
     * @param {string[]} sheet.notes kalimat di bawah judul
     * @param {string} [sheet.warning] peringatan, misalnya saat data adalah salinan terakhir
     * @param {{weight: number, sell: number|null, buyback: number|null}[]} sheet.prices
     * @param {{label: string, value: string, url?: string}[]} sheet.details keterangan di bawah tabel
     * @returns {Uint8Array}
     */
    function buildPriceWorkbook({ name, title, notes, warning, prices, details }) {
        const rows = [];
        const links = [];
        const add = (cells = [], height = 20) => rows.push({ cells, height });

        add([text(title, STYLE.title)], 32);
        notes.forEach(note => add([text(note, STYLE.note)], 22));
        if (warning) add([text(warning, STYLE.warning), ...Array.from({ length: 4 }, () => text('', STYLE.warning))], 24);
        add([], 10);
        add([
            text('Berat (gram)', STYLE.headLeft),
            ...['Harga beli (Rp)', 'Buyback (Rp)', 'Selisih (Rp)', 'Per gram (Rp)'].map(label => text(label, STYLE.headRight))
        ], 26);
        const headerRow = rows.length;

        prices.forEach(({ weight, sell, buyback }) => {
            const row = rows.length + 1;
            const missing = text('—', STYLE.missing);
            add([
                number(weight, STYLE.weight),
                sell === null ? missing : number(sell, STYLE.price),
                buyback === null ? missing : number(buyback, STYLE.amount),
                sell === null || buyback === null ? missing : number(sell - buyback, STYLE.amount, `B${row}-C${row}`),
                sell === null ? missing : number(sell / weight, STYLE.amount, `B${row}/A${row}`)
            ], 21);
        });

        add([], 14);
        add([text('Keterangan', STYLE.section)], 22);
        details.forEach(({ label, value, url }) => {
            add([text(label, STYLE.label), text(value, url ? STYLE.link : STYLE.detail)], 18);
            if (url) links.push({ reference: `B${rows.length}`, url });
        });

        const sheetXml = `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${RELATIONS}">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${headerRow + 1}" sqref="A${headerRow + 1}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="5" width="19" customWidth="1"/></cols>
<sheetData>${rows.map(({ cells, height }, index) => `<row r="${index + 1}" ht="${height}" customHeight="1">${cells.map((cell, column) => cellXml(cell, `${'ABCDE'[column]}${index + 1}`)).join('')}</row>`).join('')}</sheetData>
${links.length ? `<hyperlinks>${links.map(({ reference }, index) => `<hyperlink ref="${reference}" r:id="rId${index + 1}"/>`).join('')}</hyperlinks>` : ''}
<pageMargins left="0.6" right="0.6" top="0.7" bottom="0.7" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

        const relation = (id, type, target, external) => `<Relationship Id="${id}" Type="${RELATIONS}/${type}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ''}/>`;
        const relations = items => `${XML}<Relationships xmlns="${PACKAGE}/relationships">${items.join('')}</Relationships>`;
        const part = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
        // Excel membatasi nama lembar sampai 31 karakter dan menolak beberapa tanda baca.
        const sheetName = String(name).replace(/[\\/?*[\]:']/g, ' ').slice(0, 31);

        return zip([
            ['[Content_Types].xml', `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${part}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${part}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${part}.styles+xml"/></Types>`],
            ['_rels/.rels', relations([relation('rId1', 'officeDocument', 'xl/workbook.xml')])],
            ['xl/workbook.xml', `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
            ['xl/_rels/workbook.xml.rels', relations([relation('rId1', 'worksheet', 'worksheets/sheet1.xml'), relation('rId2', 'styles', 'styles.xml')])],
            ['xl/styles.xml', STYLES],
            ['xl/worksheets/sheet1.xml', sheetXml],
            ...(links.length ? [['xl/worksheets/_rels/sheet1.xml.rels', relations(links.map(({ url }, index) => relation(`rId${index + 1}`, 'hyperlink', url, true)))]] : [])
        ]);
    }

    const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
        let value = index;
        for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
        return value;
    });

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
        return (crc ^ 0xffffffff) >>> 0;
    }

    /** Arsip ZIP tanpa kompresi; berkasnya hanya beberapa kilobita. */
    function zip(files) {
        const encoder = new TextEncoder();
        const chunks = [];
        const directory = [];
        let offset = 0;
        const push = (target, size, fields) => {
            const view = new DataView(new ArrayBuffer(size));
            fields.forEach(([position, value, long]) => (long ? view.setUint32(position, value, true) : view.setUint16(position, value, true)));
            target.push(new Uint8Array(view.buffer));
        };
        const DATE = 0x21; // 1 Januari 1980, tanggal terkecil yang sah di ZIP

        files.forEach(([path, content]) => {
            const name = encoder.encode(path);
            const data = encoder.encode(content);
            const crc = crc32(data);
            push(chunks, 30, [[0, 0x04034b50, true], [4, 20], [6, 0x0800], [12, DATE], [14, crc, true], [18, data.length, true], [22, data.length, true], [26, name.length]]);
            chunks.push(name, data);
            push(directory, 46, [[0, 0x02014b50, true], [4, 20], [6, 20], [8, 0x0800], [14, DATE], [16, crc, true], [20, data.length, true], [24, data.length, true], [28, name.length], [42, offset, true]]);
            directory.push(name);
            offset += 30 + name.length + data.length;
        });

        const directorySize = directory.reduce((total, chunk) => total + chunk.length, 0);
        const end = [];
        push(end, 22, [[0, 0x06054b50, true], [8, files.length], [10, files.length], [12, directorySize, true], [16, offset, true]]);
        const output = new Uint8Array(offset + directorySize + 22);
        let position = 0;
        [...chunks, ...directory, ...end].forEach(chunk => {
            output.set(chunk, position);
            position += chunk.length;
        });
        return output;
    }

    const exported = { buildPriceWorkbook };
    if (typeof module !== 'undefined' && module.exports) module.exports = exported;
    else globalScope.goldPriceXlsx = exported;
})(typeof globalThis !== 'undefined' ? globalThis : this);
