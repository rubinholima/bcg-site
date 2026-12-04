import { deflateRawSync, inflateRawSync } from 'zlib';

export type ZipEntry = { name: string; data: Buffer };

export function readZip(buffer: Buffer): ZipEntry[] {
  let eocd = -1;
  const min = Math.max(0, buffer.length - 22 - 65535);
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Arquivo DOCX inválido.');
  const count = buffer.readUInt16LE(eocd + 10);
  let ptr = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(ptr) !== 0x02014b50) throw new Error('Arquivo DOCX inválido.');
    const method = buffer.readUInt16LE(ptr + 10);
    const compressedSize = buffer.readUInt32LE(ptr + 20);
    const nameLength = buffer.readUInt16LE(ptr + 28);
    const extraLength = buffer.readUInt16LE(ptr + 30);
    const commentLength = buffer.readUInt16LE(ptr + 32);
    const localOffset = buffer.readUInt32LE(ptr + 42);
    const name = buffer.subarray(ptr + 46, ptr + 46 + nameLength).toString('utf8');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed);
    entries.push({ name, data });
    ptr += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function writeZip(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const compressed = deflateRawSync(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, compressed);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(8, 10);
    header.writeUInt32LE(compressed.length, 20);
    header.writeUInt32LE(entry.data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, eocd]);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function docxPlainText(buffer: Buffer): string {
  return readZip(buffer)
    .filter((entry) => entry.name.startsWith('word/') && entry.name.endsWith('.xml'))
    .map((entry) => entry.data.toString('utf8').replace(/<[^>]+>/g, ' '))
    .join('\n');
}

export function listPlaceholders(buffer: Buffer): string[] {
  return docxPlainText(buffer).match(/\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/g)?.map((item) => item.replace(/[{}\s]/g, '')) ?? [];
}

export function ambiguousAmountPlaceholders(placeholders: string[]): boolean {
  return placeholders.filter((item) => item === 'contract.amount').length > 1;
}

export function fillDocxTemplate(
  docx: Buffer,
  values: Record<string, string>,
  repeats: Record<string, Array<Record<string, string>>> = {},
): Buffer {
  const entries = readZip(docx).map((entry) => {
    if (!entry.name.startsWith('word/') || !entry.name.endsWith('.xml')) return entry;
    let xml = entry.data.toString('utf8');
    xml = xml.replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_match, name: string, inner: string) =>
      (repeats[name] ?? [])
        .map((row) => inner.replace(/\{\{item\.(\w+)\}\}/g, (_item, key: string) => escapeXml(row[key] ?? '')))
        .join(''),
    );
    xml = xml.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (token, key: string) =>
      values[key] != null && values[key] !== '' ? escapeXml(values[key]) : token,
    );
    return { name: entry.name, data: Buffer.from(xml) };
  });
  return writeZip(entries);
}
