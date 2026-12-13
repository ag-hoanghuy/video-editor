import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import type { Readable } from 'node:stream';
import archiver from 'archiver';
import { assignMaterialIds, buildDraftContent, buildDraftMeta } from './build-draft';
import { COVER_FILE, MEDIA_DIR } from './config';
import { ExportOptions, Timeline } from './types';
import { validateTimeline } from './validate';

function guideText(name: string): string {
  return [
    'GÓI DỰNG CAPCUT — WINDOWS',
    '',
    'Gói này chứa một project CapCut gồm video, ảnh và chữ trên cùng timeline.',
    'Không cần cài Python hay chạy file EXE/BAT/PowerShell nào.',
    '',
    'CÁCH MỞ',
    '1. Đóng hẳn CapCut.',
    '2. Giải nén ZIP này ra một thư mục tạm.',
    `3. Copy NGUYÊN thư mục ${name} (thư mục có draft_content.json bên trong)`,
    '   vào thư mục nháp của CapCut. Vị trí thường gặp:',
    '   %LOCALAPPDATA%\\CapCut\\User Data\\Projects\\com.lveditor.draft',
    '   (CapCut > Settings > Global Settings > Drafts location nếu máy bạn khác.)',
    '   Không copy cả thư mục bao ngoài chứa file này.',
    `4. Mở CapCut, mở project ${name} trong danh sách nháp.`,
    '   Nếu chưa thấy, thoát hẳn CapCut rồi mở lại.',
    '',
  ].join('\r\n');
}

/**
 * Kiểm tra timeline rồi trả về stream ZIP:
 *   HUONG-DAN.txt
 *   <name>/draft_content.json, draft_meta_info.json, draft_cover.jpg, media/<file>
 * Ném CapcutExportError (trước khi tạo stream) nếu timeline hoặc media không hợp lệ.
 */
export async function exportCapcutZip(
  timeline: Timeline,
  options: ExportOptions,
): Promise<Readable> {
  validateTimeline(timeline);

  const newId = options.idGenerator ?? (() => randomUUID().toUpperCase());
  let mediaBytes = 0;
  for (const asset of timeline.assets) mediaBytes += await options.mediaSource.size(asset.file);

  const ctx = { draftId: newId(), nowUs: options.nowUs ?? Date.now() * 1000, newId, mediaBytes };
  const materialIds = assignMaterialIds(timeline, newId);
  const content = buildDraftContent(timeline, ctx, materialIds);
  const meta = buildDraftMeta(timeline, ctx, materialIds);

  const root = timeline.name;
  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.append(guideText(root), { name: 'HUONG-DAN.txt' });
  archive.append(content, { name: `${root}/draft_content.json` });
  archive.append(meta, { name: `${root}/draft_meta_info.json` });
  archive.append(options.cover, { name: `${root}/${COVER_FILE}` });
  for (const asset of timeline.assets) {
    archive.append(options.mediaSource.open(asset.file), {
      name: `${root}/${MEDIA_DIR}/${posix.basename(asset.file)}`,
      store: true,
    });
  }
  archive.finalize().catch((error: Error) => archive.destroy(error));
  return archive;
}
