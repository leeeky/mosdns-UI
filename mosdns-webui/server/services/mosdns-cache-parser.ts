import { gunzipSync } from "node:zlib";

export interface CacheEntry {
  domain: string;
  type: string;
  value: string;
  ttl: number;
}

type CachedDumpEntry = {
  msg?: Buffer;
  cacheExpirationTime?: number;
  msgExpirationTime?: number;
};

type DnsAnswer = {
  domain: string;
  type: string;
  value: string;
  ttl: number;
};

const MOSDNS_DUMP_MAX_BLOCK_LENGTH = 1 << 20;
const DNS_TYPE_A = 1;
const DNS_TYPE_CNAME = 5;
const DNS_TYPE_TXT = 16;
const DNS_TYPE_AAAA = 28;
const MAX_DNS_POINTERS = 32;

export function parseMosdnsCacheDump(rawDump: Buffer | Uint8Array, nowUnix = Math.floor(Date.now() / 1000)): CacheEntry[] {
  let dump: Buffer;
  try {
    dump = gunzipSync(Buffer.from(rawDump));
  } catch {
    return [];
  }

  const entries: CacheEntry[] = [];
  let offset = 0;

  while (offset < dump.length) {
    if (dump.length - offset < 8) break;
    const blockLength = Number(dump.readBigUInt64BE(offset));
    offset += 8;
    if (!Number.isSafeInteger(blockLength) || blockLength < 0 || blockLength > MOSDNS_DUMP_MAX_BLOCK_LENGTH) break;
    if (offset + blockLength > dump.length) break;

    const block = dump.subarray(offset, offset + blockLength);
    offset += blockLength;

    for (const dumpEntry of parseCacheDumpBlock(block)) {
      if (dumpEntry.cacheExpirationTime !== undefined && dumpEntry.cacheExpirationTime <= nowUnix) continue;
      if (!dumpEntry.msg) continue;

      const ttlFromExpiration = dumpEntry.msgExpirationTime && dumpEntry.msgExpirationTime > 0
        ? Math.max(0, dumpEntry.msgExpirationTime - nowUnix)
        : undefined;

      for (const answer of parseDnsAnswers(dumpEntry.msg)) {
        entries.push({
          domain: answer.domain,
          type: answer.type,
          value: answer.value,
          ttl: ttlFromExpiration ?? Math.max(0, answer.ttl),
        });
      }
    }
  }

  return entries.sort((a, b) => (
    a.domain.localeCompare(b.domain)
    || a.type.localeCompare(b.type)
    || a.value.localeCompare(b.value)
  ));
}

function parseCacheDumpBlock(block: Buffer): CachedDumpEntry[] {
  const entries: CachedDumpEntry[] = [];
  let offset = 0;

  while (offset < block.length) {
    const tag = readVarint(block, offset);
    if (!tag) break;
    offset = tag.offset;

    const fieldNumber = Math.floor(tag.value / 8);
    const wireType = tag.value & 0x07;

    if (fieldNumber === 1 && wireType === 2) {
      const length = readVarint(block, offset);
      if (!length) break;
      offset = length.offset;
      if (offset + length.value > block.length) break;
      entries.push(parseCachedEntry(block.subarray(offset, offset + length.value)));
      offset += length.value;
      continue;
    }

    const skippedOffset = skipProtobufField(block, offset, wireType);
    if (skippedOffset === null) break;
    offset = skippedOffset;
  }

  return entries;
}

function parseCachedEntry(buffer: Buffer): CachedDumpEntry {
  const entry: CachedDumpEntry = {};
  let offset = 0;

  while (offset < buffer.length) {
    const tag = readVarint(buffer, offset);
    if (!tag) break;
    offset = tag.offset;

    const fieldNumber = Math.floor(tag.value / 8);
    const wireType = tag.value & 0x07;

    if ((fieldNumber === 1 || fieldNumber === 2) && wireType === 2) {
      const length = readVarint(buffer, offset);
      if (!length) break;
      offset = length.offset;
      if (offset + length.value > buffer.length) break;
      if (fieldNumber === 2) {
        entry.msg = buffer.subarray(offset, offset + length.value);
      }
      offset += length.value;
      continue;
    }

    if ((fieldNumber === 3 || fieldNumber === 4 || fieldNumber === 5) && wireType === 0) {
      const value = readVarint(buffer, offset);
      if (!value) break;
      offset = value.offset;
      if (fieldNumber === 3) entry.cacheExpirationTime = value.value;
      if (fieldNumber === 4) entry.msgExpirationTime = value.value;
      continue;
    }

    const skippedOffset = skipProtobufField(buffer, offset, wireType);
    if (skippedOffset === null) break;
    offset = skippedOffset;
  }

  return entry;
}

function readVarint(buffer: Buffer, offset: number): { value: number; offset: number } | null {
  let value = 0;
  let multiplier = 1;

  for (let i = 0; i < 10; i += 1) {
    if (offset >= buffer.length) return null;
    const byte = buffer[offset]!;
    offset += 1;
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) {
      return Number.isSafeInteger(value) ? { value, offset } : null;
    }
    multiplier *= 128;
  }

  return null;
}

function skipProtobufField(buffer: Buffer, offset: number, wireType: number): number | null {
  if (wireType === 0) {
    return readVarint(buffer, offset)?.offset ?? null;
  }
  if (wireType === 1) {
    return offset + 8 <= buffer.length ? offset + 8 : null;
  }
  if (wireType === 2) {
    const length = readVarint(buffer, offset);
    if (!length) return null;
    return length.offset + length.value <= buffer.length ? length.offset + length.value : null;
  }
  if (wireType === 5) {
    return offset + 4 <= buffer.length ? offset + 4 : null;
  }
  return null;
}

function parseDnsAnswers(message: Buffer): DnsAnswer[] {
  if (message.length < 12) return [];

  const questionCount = message.readUInt16BE(4);
  const answerCount = message.readUInt16BE(6);
  const answers: DnsAnswer[] = [];
  let offset = 12;

  for (let i = 0; i < questionCount; i += 1) {
    const questionName = readDnsName(message, offset);
    if (!questionName) return answers;
    offset = questionName.offset + 4;
    if (offset > message.length) return answers;
  }

  for (let i = 0; i < answerCount; i += 1) {
    const answerName = readDnsName(message, offset);
    if (!answerName) return answers;
    offset = answerName.offset;
    if (offset + 10 > message.length) return answers;

    const type = message.readUInt16BE(offset);
    const ttl = message.readUInt32BE(offset + 4);
    const dataLength = message.readUInt16BE(offset + 8);
    offset += 10;
    if (offset + dataLength > message.length) return answers;

    const value = parseRecordValue(message, offset, dataLength, type);
    if (value) {
      answers.push({
        domain: normalizeDnsName(answerName.name),
        type: dnsTypeName(type),
        value,
        ttl,
      });
    }
    offset += dataLength;
  }

  return answers;
}

function readDnsName(message: Buffer, offset: number): { name: string; offset: number } | null {
  const labels: string[] = [];
  const visitedPointers = new Set<number>();
  let cursor = offset;
  let nextOffset = offset;
  let jumped = false;
  let pointerCount = 0;

  while (cursor < message.length) {
    const length = message[cursor]!;

    if ((length & 0xc0) === 0xc0) {
      if (cursor + 1 >= message.length) return null;
      const pointer = ((length & 0x3f) << 8) | message[cursor + 1]!;
      if (pointer >= message.length || visitedPointers.has(pointer)) return null;
      visitedPointers.add(pointer);
      pointerCount += 1;
      if (pointerCount > MAX_DNS_POINTERS) return null;
      if (!jumped) nextOffset = cursor + 2;
      cursor = pointer;
      jumped = true;
      continue;
    }

    if ((length & 0xc0) !== 0) return null;

    cursor += 1;
    if (length === 0) {
      if (!jumped) nextOffset = cursor;
      return { name: labels.join("."), offset: nextOffset };
    }

    if (cursor + length > message.length) return null;
    labels.push(message.toString("utf8", cursor, cursor + length));
    cursor += length;
    if (!jumped) nextOffset = cursor;
  }

  return null;
}

function parseRecordValue(message: Buffer, offset: number, length: number, type: number): string | null {
  const record = message.subarray(offset, offset + length);

  if (type === DNS_TYPE_A) {
    return record.length === 4 ? [...record].join(".") : null;
  }

  if (type === DNS_TYPE_AAAA) {
    if (record.length !== 16) return null;
    const groups: string[] = [];
    for (let i = 0; i < 16; i += 2) {
      groups.push(record.readUInt16BE(i).toString(16));
    }
    return groups.join(":");
  }

  if (type === DNS_TYPE_CNAME) {
    const name = readDnsName(message, offset);
    return name ? normalizeDnsName(name.name) : null;
  }

  if (type === DNS_TYPE_TXT) {
    const chunks: string[] = [];
    let cursor = 0;
    while (cursor < record.length) {
      const chunkLength = record[cursor]!;
      cursor += 1;
      if (cursor + chunkLength > record.length) return null;
      chunks.push(record.toString("utf8", cursor, cursor + chunkLength));
      cursor += chunkLength;
    }
    return chunks.join("");
  }

  return null;
}

function dnsTypeName(type: number): string {
  if (type === DNS_TYPE_A) return "A";
  if (type === DNS_TYPE_AAAA) return "AAAA";
  if (type === DNS_TYPE_CNAME) return "CNAME";
  if (type === DNS_TYPE_TXT) return "TXT";
  return String(type);
}

function normalizeDnsName(name: string): string {
  return name.endsWith(".") ? name.slice(0, -1) : name;
}
