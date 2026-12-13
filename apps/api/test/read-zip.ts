import type { Readable } from 'node:stream';
import { inflateRawSync } from 'node:zlib';

// Đọc các mục trong ZIP (archiver nén deflate hoặc lưu nguyên) mà không cần thêm thư viện giải nén.
export async function readZip(stream: Readable): Promise<Map<string, Buffer>> {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk as Buffer));
  }

  const zip = Buffer.concat(chunks);
  const entries = new Map<string, Buffer>();
  let offset = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const total = zip.readUInt16LE(offset + 10);
  offset = zip.readUInt32LE(offset + 16);

  for (let index = 0; index < total; index++) {
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.toString('utf8', offset + 46, offset + 46 + nameLength);
    const dataStart =
      localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    entries.set(name, method === 8 ? inflateRawSync(data) : data);
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}
