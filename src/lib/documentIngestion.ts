import { unzipSync } from 'fflate';
import type { ContextDocument } from '../engine/types.ts';
import { MAX_CONTENT_LENGTH, MAX_DOCUMENTS } from '../engine/validation.ts';
import { apiUrl } from './api.ts';

const ALLOWED_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.eml',
  '.pdf',
  '.docx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);
const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4MB per uploaded document
const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024; // Zip-bomb ceiling for extracted DOCX XML

export interface DuplicateMatch {
  docId: string;
  matchedDocId: string;
  filename: string;
  matchType: 'exact_hash' | 'near_duplicate';
  similarity: number;
}

export interface IngestedDocumentResult {
  documents: ContextDocument[];
  errors: string[];
  warnings: string[];
  duplicates: DuplicateMatch[];
  sourceMeta: Array<{
    docId: string;
    filename: string;
    format: string;
    extractionMethod: 'plain_text' | 'pdf_text' | 'pdf_ocr' | 'image_ocr' | 'docx_xml' | 'json';
    contentHash: string;
  }>;
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function normalizeForDedup(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
}

async function computeSha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(normalizeForDedup(text));
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(normalizeForDedup(a).split(' ').filter((w) => w.length > 2));
  const setB = new Set(normalizeForDedup(b).split(' ').filter((w) => w.length > 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function inferMetadataFromContent(filename: string, text: string): Pick<ContextDocument, 'type' | 'authority' | 'status' | 'date'> {
  const lower = `${filename} ${text}`.toLowerCase();
  let type: ContextDocument['type'] = 'student_record';
  if (/\b(?:exception|waiver|exemption|relaxed\s+to)\b/.test(lower)) {
    type = 'exception';
  } else if (/\b(?:correction|corrigendum|errata|revaluation|revised\s+to|amends)\b/.test(lower)) {
    type = 'correction';
  } else if (/\b(?:policy|circular|guideline|minimum\s+cgpa|eligibility\s+criteria)\b/.test(lower)) {
    type = 'policy';
  } else if (/\b(?:whatsapp|telegram|email|chat|message|rumor|note)\b/.test(lower)) {
    type = 'message';
  }

  const authority: ContextDocument['authority'] =
    /\b(?:unofficial|informal|whatsapp|telegram|rumor|unverified)\b/.test(lower) ? 'unofficial' : 'official';

  let status: ContextDocument['status'] | undefined = 'final';
  if (/\b(?:draft|proposed|preliminary|tentative)\b/.test(lower)) {
    status = 'draft';
  } else if (/\b(?:superseded|revoked|obsolete|archived)\b/.test(lower)) {
    status = 'superseded';
  } else if (authority === 'unofficial') {
    status = undefined;
  }

  const dateMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  return {
    type,
    authority,
    ...(status ? { status } : {}),
    ...(dateMatch ? { date: dateMatch[1] } : {}),
  };
}

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextOperators(decodedStream: string): string[] {
  const pieces: string[] = [];
  const tjMatches = decodedStream.matchAll(/\(((?:\\.|[^\\()])*)\)\s*Tj/g);
  for (const m of tjMatches) {
    pieces.push(decodePdfLiteralString(m[1]));
  }
  const tjArrayMatches = decodedStream.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
  for (const m of tjArrayMatches) {
    const inner = m[1];
    const parts = Array.from(inner.matchAll(/\(((?:\\.|[^\\()])*)\)/g)).map((p) => decodePdfLiteralString(p[1]));
    if (parts.length > 0) pieces.push(parts.join(''));
  }
  return pieces;
}

async function inflateBytes(data: Uint8Array): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const safeBytes = new Uint8Array(data.byteLength);
    safeBytes.set(data);
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([safeBytes]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new TextDecoder('latin1').decode(buf);
  } catch {
    return null;
  }
}

async function extractPdfTextLayer(buffer: ArrayBuffer): Promise<{ text: string; encrypted: boolean; validPdf: boolean; warning?: string }> {
  const bytes = new Uint8Array(buffer);
  const latin = new TextDecoder('latin1').decode(bytes);
  if (!latin.startsWith('%PDF-')) {
    return { text: '', encrypted: false, validPdf: false };
  }
  if (/\/Encrypt\b/.test(latin)) {
    return { text: '', encrypted: true, validPdf: true };
  }

  const collected: string[] = [];
  let searchOffset = 0;
  let streamCount = 0;
  while (searchOffset < latin.length && streamCount < 60) {
    const streamStart = latin.indexOf('stream', searchOffset);
    if (streamStart === -1) break;
    const endStart = latin.indexOf('endstream', streamStart + 6);
    if (endStart === -1) break;
    streamCount++;

    const headerWindow = latin.slice(Math.max(0, streamStart - 300), streamStart);
    let dataStart = streamStart + 6;
    if (latin[dataStart] === '\r' && latin[dataStart + 1] === '\n') dataStart += 2;
    else if (latin[dataStart] === '\n' || latin[dataStart] === '\r') dataStart += 1;

    let dataEnd = endStart;
    while (dataEnd > dataStart && (latin[dataEnd - 1] === '\n' || latin[dataEnd - 1] === '\r')) {
      dataEnd--;
    }

    if (/\/FlateDecode\b/.test(headerWindow)) {
      const inflated = await inflateBytes(bytes.subarray(dataStart, dataEnd));
      if (inflated) collected.push(...extractTextOperators(inflated));
    } else {
      collected.push(...extractTextOperators(latin.slice(dataStart, dataEnd)));
    }
    searchOffset = endStart + 9;
  }

  if (collected.length === 0) {
    collected.push(...extractTextOperators(latin));
  }

  const cleaned = collected
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E\n\t]/g, '')
    .trim();

  const truncated = cleaned.length > MAX_CONTENT_LENGTH;
  return {
    text: truncated ? cleaned.slice(0, MAX_CONTENT_LENGTH) : cleaned,
    encrypted: false,
    validPdf: true,
    warning: truncated
      ? `PDF text exceeded ${MAX_CONTENT_LENGTH.toLocaleString()} characters and was safely truncated.`
      : undefined,
  };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function extractDocxText(buffer: ArrayBuffer): { text: string; warning?: string } {
  const bytes = new Uint8Array(buffer);
  // Check PK zip signature
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('File is not a valid DOCX ZIP archive.');
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    let entriesSeen = 0;
    unzipped = unzipSync(bytes, {
      filter: (file) => {
        entriesSeen++;
        if (entriesSeen > 250) return false;
        return file.name === 'word/document.xml' || file.name === 'word/header1.xml' || file.name === 'word/footer1.xml';
      },
    });
  } catch {
    throw new Error('Corrupted or unreadable DOCX archive.');
  }

  const docXmlBytes = unzipped['word/document.xml'];
  if (!docXmlBytes) {
    throw new Error('DOCX archive does not contain word/document.xml.');
  }
  if (docXmlBytes.byteLength > MAX_DOCX_XML_BYTES) {
    throw new Error('DOCX document XML exceeds safe 8MB decompression limit.');
  }

  const xmlParts = [
    unzipped['word/header1.xml'],
    docXmlBytes,
    unzipped['word/footer1.xml'],
  ].filter((x): x is Uint8Array => Boolean(x));

  const paragraphs: string[] = [];
  const decoder = new TextDecoder('utf-8');
  for (const part of xmlParts) {
    const xml = decoder.decode(part);
    const paraBlocks = xml.split(/<\/w:p>/i);
    for (const block of paraBlocks) {
      const textRuns = Array.from(block.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi)).map((m) => decodeXmlEntities(m[1]));
      const line = textRuns.join('').replace(/\s+/g, ' ').trim();
      if (line) paragraphs.push(line);
    }
  }

  const combined = paragraphs.join('\n').trim();
  if (!combined || combined.length < 3) {
    throw new Error('DOCX file contains no readable text content.');
  }

  const truncated = combined.length > MAX_CONTENT_LENGTH;
  return {
    text: truncated ? combined.slice(0, MAX_CONTENT_LENGTH) : combined,
    warning: truncated
      ? `DOCX text exceeded ${MAX_CONTENT_LENGTH.toLocaleString()} characters and was safely truncated.`
      : undefined,
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function runServerOcr(
  buffer: ArrayBuffer,
  mimeType: string,
  filename: string,
  idToken?: string | null
): Promise<{ text: string; note?: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;

  const res = await fetch(apiUrl('/api/ocr/extract'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      mimeType,
      filename,
      base64Data: arrayBufferToBase64(buffer),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    text?: string;
    confidenceNote?: string;
    error?: string;
  };
  if (!res.ok || !data.text) {
    throw new Error(data.error || `OCR failed (HTTP ${res.status}).`);
  }
  return { text: data.text.trim(), note: data.confidenceNote };
}

function nextDocId(existing: Set<string>, startNum: number): string {
  let n = startNum;
  let candidate = `D${n}`;
  while (existing.has(candidate)) {
    n++;
    candidate = `D${n}`;
  }
  existing.add(candidate);
  return candidate;
}

export async function ingestUploadedFiles(
  files: FileList | File[],
  existingDocuments: ContextDocument[],
  options?: { idToken?: string | null }
): Promise<IngestedDocumentResult> {
  const fileArray = Array.from(files);
  const documents: ContextDocument[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const duplicates: DuplicateMatch[] = [];
  const sourceMeta: IngestedDocumentResult['sourceMeta'] = [];

  const usedIds = new Set(existingDocuments.map((d) => d.id));
  const hashIndex = new Map<string, string>();
  const textPool: Array<{ id: string; content: string }> = [];

  for (const existing of existingDocuments) {
    const h = await computeSha256(existing.content);
    hashIndex.set(h, existing.id);
    textPool.push({ id: existing.id, content: existing.content });
  }

  if (existingDocuments.length >= MAX_DOCUMENTS) {
    return {
      documents,
      errors: [`Document collection is already at the ${MAX_DOCUMENTS}-document maximum.`],
      warnings,
      duplicates,
      sourceMeta,
    };
  }

  const registerDocAndCheckDup = async (
    doc: ContextDocument,
    filename: string,
    format: string,
    extractionMethod: IngestedDocumentResult['sourceMeta'][number]['extractionMethod']
  ) => {
    const contentHash = await computeSha256(doc.content);
    const exactMatch = hashIndex.get(contentHash);
    if (exactMatch) {
      duplicates.push({
        docId: doc.id,
        matchedDocId: exactMatch,
        filename,
        matchType: 'exact_hash',
        similarity: 1,
      });
      warnings.push(`Duplicate detected: "${filename}" (${doc.id}) has identical text to ${exactMatch}.`);
    } else {
      for (const prior of textPool) {
        const sim = jaccardSimilarity(doc.content, prior.content);
        if (sim >= 0.85) {
          duplicates.push({
            docId: doc.id,
            matchedDocId: prior.id,
            filename,
            matchType: 'near_duplicate',
            similarity: Number(sim.toFixed(2)),
          });
          warnings.push(
            `Near-duplicate detected: "${filename}" (${doc.id}) is ${Math.round(sim * 100)}% similar to ${prior.id}. Review version differences.`
          );
          break;
        }
      }
      hashIndex.set(contentHash, doc.id);
    }

    textPool.push({ id: doc.id, content: doc.content });
    documents.push(doc);
    sourceMeta.push({
      docId: doc.id,
      filename,
      format,
      extractionMethod,
      contentHash,
    });
  };

  for (const file of fileArray) {
    if (usedIds.size >= MAX_DOCUMENTS) {
      warnings.push(`Skipped "${file.name}": reached maximum of ${MAX_DOCUMENTS} documents.`);
      continue;
    }

    const ext = getExtension(file.name);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      errors.push(
        `Rejected "${file.name}": unsupported file type "${ext || 'none'}". Allowed: .txt, .md, .docx, .pdf, .json, .csv, .eml, .png, .jpg, .webp.`
      );
      continue;
    }

    if (file.size === 0) {
      errors.push(`Rejected "${file.name}": file is empty.`);
      continue;
    }

    if (file.size > MAX_FILE_BYTES) {
      errors.push(`Rejected "${file.name}": exceeds 4MB per-file upload limit.`);
      continue;
    }

    try {
      if (ext === '.json') {
        const raw = await file.text();
        const parsed = JSON.parse(raw) as unknown;
        const rawDocs: unknown[] = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { documents?: unknown[] }).documents)
          ? (parsed as { documents: unknown[] }).documents
          : [];

        if (rawDocs.length === 0) {
          errors.push(`Rejected "${file.name}": JSON must be a documents array or object containing "documents".`);
          continue;
        }

        let importedFromFile = 0;
        let skippedInvalid = 0;
        for (const item of rawDocs) {
          if (usedIds.size >= MAX_DOCUMENTS) {
            warnings.push(`Truncated "${file.name}" at ${MAX_DOCUMENTS} total documents.`);
            break;
          }
          if (!item || typeof item !== 'object') {
            skippedInvalid++;
            continue;
          }
          const obj = item as Record<string, unknown>;
          const rawText =
            typeof obj.content === 'string'
              ? obj.content
              : typeof obj.text === 'string'
              ? obj.text
              : '';
          const trimmedText = rawText.trim();
          if (!trimmedText) {
            skippedInvalid++;
            continue;
          }
          const desiredId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
          const id =
            desiredId && !usedIds.has(desiredId)
              ? (usedIds.add(desiredId), desiredId)
              : nextDocId(usedIds, usedIds.size + 1);
          const inferred = inferMetadataFromContent(file.name, trimmedText);
          const docType =
            typeof obj.type === 'string' && obj.type.trim() ? obj.type.trim() : inferred.type;
          const docAuthority =
            typeof obj.authority === 'string' && obj.authority.trim()
              ? obj.authority.trim()
              : inferred.authority;
          const docStatus =
            typeof obj.status === 'string' && obj.status.trim()
              ? obj.status.trim()
              : inferred.status;
          const docDate =
            typeof obj.date === 'string' && obj.date.trim() ? obj.date.trim() : inferred.date;

          await registerDocAndCheckDup(
            {
              id,
              type: docType,
              authority: docAuthority,
              ...(docStatus ? { status: docStatus } : {}),
              ...(docDate ? { date: docDate } : {}),
              ...(typeof obj.source === 'string' && obj.source.trim()
                ? { source: obj.source.trim() }
                : {}),
              ...(typeof obj.title === 'string' && obj.title.trim()
                ? { title: obj.title.trim() }
                : {}),
              ...(typeof obj.superseded_doc_id === 'string' && obj.superseded_doc_id.trim()
                ? { superseded_doc_id: obj.superseded_doc_id.trim() }
                : {}),
              ...(typeof obj.supersedes === 'string' && obj.supersedes.trim()
                ? { supersedes: obj.supersedes.trim() }
                : Array.isArray(obj.supersedes)
                ? { supersedes: obj.supersedes.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) }
                : {}),
              ...(typeof obj.corrects === 'string' && obj.corrects.trim()
                ? { corrects: obj.corrects.trim() }
                : Array.isArray(obj.corrects)
                ? { corrects: obj.corrects.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) }
                : {}),
              ...(typeof obj.replaces === 'string' && obj.replaces.trim()
                ? { replaces: obj.replaces.trim() }
                : Array.isArray(obj.replaces)
                ? { replaces: obj.replaces.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) }
                : {}),
              ...(typeof obj.effective_from === 'string' && obj.effective_from.trim()
                ? { effective_from: obj.effective_from.trim() }
                : {}),
              ...(typeof obj.valid_until === 'string' && obj.valid_until.trim()
                ? { valid_until: obj.valid_until.trim() }
                : {}),
              content: trimmedText.slice(0, MAX_CONTENT_LENGTH),
            },
            file.name,
            'json',
            'json'
          );
          importedFromFile++;
        }
        if (skippedInvalid > 0) {
          warnings.push(
            `Skipped ${skippedInvalid} invalid or empty entr${skippedInvalid === 1 ? 'y' : 'ies'} in "${file.name}".`
          );
        }
        if (importedFromFile === 0) {
          errors.push(
            `Rejected "${file.name}": no valid documents with non-empty "content" or "text" were found.`
          );
        }
        continue;
      }

      let extractedText = '';
      let method: IngestedDocumentResult['sourceMeta'][number]['extractionMethod'] = 'plain_text';

      if (ext === '.docx') {
        const buffer = await file.arrayBuffer();
        const docxResult = extractDocxText(buffer);
        extractedText = docxResult.text;
        method = 'docx_xml';
        if (docxResult.warning) warnings.push(`"${file.name}": ${docxResult.warning}`);
      } else if (ext === '.pdf') {
        const buffer = await file.arrayBuffer();
        const pdfResult = await extractPdfTextLayer(buffer);
        if (!pdfResult.validPdf) {
          errors.push(`Rejected "${file.name}": invalid PDF header.`);
          continue;
        }
        if (pdfResult.encrypted) {
          errors.push(`Rejected "${file.name}": encrypted/password-protected PDFs cannot be extracted.`);
          continue;
        }
        if (pdfResult.text.length >= 4) {
          extractedText = pdfResult.text;
          method = 'pdf_text';
          if (pdfResult.warning) warnings.push(`"${file.name}": ${pdfResult.warning}`);
        } else {
          // Scanned PDF: escalate to explicit server-side Gemini OCR
          const ocr = await runServerOcr(buffer, 'application/pdf', file.name, options?.idToken);
          extractedText = ocr.text.slice(0, MAX_CONTENT_LENGTH);
          method = 'pdf_ocr';
          warnings.push(
            `"${file.name}": Scanned PDF processed via OCR. ${ocr.note ?? 'Verify extracted text and metadata.'}`
          );
        }
      } else if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
        const buffer = await file.arrayBuffer();
        const mime = ext === '.jpg' ? 'image/jpeg' : `image/${ext.slice(1)}`;
        const ocr = await runServerOcr(buffer, mime, file.name, options?.idToken);
        extractedText = ocr.text.slice(0, MAX_CONTENT_LENGTH);
        method = 'image_ocr';
        warnings.push(
          `"${file.name}": Image processed via OCR. ${ocr.note ?? 'Verify extracted text and metadata.'}`
        );
      } else {
        const raw = await file.text();
        if (raw.includes('\u0000')) {
          errors.push(`Rejected "${file.name}": binary content detected inside text file.`);
          continue;
        }
        extractedText = raw.trim();
        if (!extractedText) {
          errors.push(`Rejected "${file.name}": no readable text content.`);
          continue;
        }
        if (extractedText.length > MAX_CONTENT_LENGTH) {
          warnings.push(`"${file.name}" exceeded ${MAX_CONTENT_LENGTH.toLocaleString()} characters and was truncated.`);
          extractedText = extractedText.slice(0, MAX_CONTENT_LENGTH);
        }
      }

      const id = nextDocId(usedIds, usedIds.size + 1);
      const inferred = inferMetadataFromContent(file.name, extractedText);
      await registerDocAndCheckDup(
        {
          id,
          ...inferred,
          content: extractedText,
        },
        file.name,
        ext.slice(1),
        method
      );
    } catch (err) {
      errors.push(`Failed to read "${file.name}": ${err instanceof Error ? err.message : 'Unknown error.'}`);
    }
  }

  return { documents, errors, warnings, duplicates, sourceMeta };
}
