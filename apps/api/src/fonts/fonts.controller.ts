import { Controller, Get, Header, NotFoundException, Param, StreamableFile } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { editorFontFiles, editorFontsDirectory } from './editor-fonts';

// Phần xem trước nạp đúng tệp font mà máy chủ dùng để vẽ chữ vào MP4.
@Controller('api/fonts')
export class FontsController {
  @Get(':file')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  getFont(@Param('file') file: string): StreamableFile {
    if (!editorFontFiles.has(file)) {
      throw new NotFoundException('Không có font này.');
    }

    return new StreamableFile(createReadStream(join(editorFontsDirectory, file)), {
      type: 'font/ttf',
    });
  }
}
