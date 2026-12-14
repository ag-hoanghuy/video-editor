import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { assignMaterialIds, buildDraftContent, buildDraftMeta } from './build-draft';
import { COVER_FILE, MEDIA_DIR } from './config';
import { CapcutPackage, ExportOptions, Timeline } from './types';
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
 * Kiểm tra timeline rồi trả về danh sách tệp của gói:
 *   HUONG-DAN.txt
 *   <name>/draft_content.json, draft_meta_info.json, draft_cover.jpg, media/<file>
 * Ném CapcutExportError nếu timeline hoặc media không hợp lệ.
 */
export async function buildCapcutPackage(
  timeline: Timeline,
  options: ExportOptions,
): Promise<CapcutPackage> {
  validateTimeline(timeline);

  const newId = options.idGenerator ?? (() => randomUUID().toUpperCase());
  let mediaBytes = 0;
  for (const asset of timeline.assets) mediaBytes += await options.mediaSource.size(asset.file);

  const ctx = { draftId: newId(), nowUs: options.nowUs ?? Date.now() * 1000, newId, mediaBytes };
  const materialIds = assignMaterialIds(timeline, newId);
  const root = timeline.name;

  return {
    files: [
      { path: 'HUONG-DAN.txt', data: guideText(root) },
      { path: `${root}/draft_content.json`, data: buildDraftContent(timeline, ctx, materialIds) },
      { path: `${root}/draft_meta_info.json`, data: buildDraftMeta(timeline, ctx, materialIds) },
      { path: `${root}/${COVER_FILE}`, data: options.cover },
    ],
    media: timeline.assets.map((asset) => ({
      path: `${root}/${MEDIA_DIR}/${posix.basename(asset.file)}`,
      file: asset.file,
    })),
  };
}
