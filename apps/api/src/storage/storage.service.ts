import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetBucketCorsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
  UploadPartCommand,
  type CORSRule,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { R2_CONFIG, type R2Config } from './r2.config';

interface CreatePresignedPutUrlOptions {
  contentType: string;
  objectKey: string;
}

interface UploadFileOptions {
  contentType: string;
  filePath: string;
  objectKey: string;
}

interface DownloadObjectOptions {
  signal?: AbortSignal;
  onBytes?: (byteLength: number) => void;
}

export interface PresignedUrlResult {
  url: string;
  expiresIn: number;
}

export interface StoredPart {
  partNumber: number;
  sizeBytes: number;
  etag: string;
}

function isMissingObjectError(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    (error.name === 'NotFound' ||
      error.name === 'NoSuchKey' ||
      error.$metadata.httpStatusCode === 404)
  );
}

function isMissingCorsError(error: unknown): boolean {
  return error instanceof S3ServiceException && error.name === 'NoSuchCORSConfiguration';
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client;

  constructor(@Inject(R2_CONFIG) private readonly config: R2Config) {
    this.client = new S3Client({
      region: 'auto',
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      // SDK mặc định gắn checksum CRC32 của body rỗng vào URL ký; browser PUT phần thật lên R2 sẽ bị từ chối.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async createPresignedPutUrl(options: CreatePresignedPutUrlOptions): Promise<PresignedUrlResult> {
    const command = new PutObjectCommand({
      Bucket: this.config.bucket,
      Key: options.objectKey,
      ContentType: options.contentType,
    });

    return this.sign(command, new Set(['content-type']));
  }

  async createPresignedGetUrl(objectKey: string): Promise<PresignedUrlResult> {
    const command = new GetObjectCommand({
      Bucket: this.config.bucket,
      Key: objectKey,
    });

    return this.sign(command);
  }

  // URL xem gắn vào thẻ <video>/<img> dùng suốt phiên làm việc nên có thời hạn dài hơn URL tải lên.
  async createPresignedContentUrl(objectKey: string): Promise<string> {
    const command = new GetObjectCommand({ Bucket: this.config.bucket, Key: objectKey });
    return getSignedUrl(this.client, command, { expiresIn: this.config.playbackUrlTtlSeconds });
  }

  async downloadObjectToFile(
    objectKey: string,
    filePath: string,
    options: DownloadObjectOptions = {},
  ): Promise<void> {
    const response = await this.getObject(objectKey);

    if (!response.Body || !(response.Body instanceof Readable)) {
      throw new Error('R2 không trả về stream cho video nguồn.');
    }

    const { onBytes, signal } = options;

    await pipeline(
      response.Body,
      async function* (source: AsyncIterable<Buffer>) {
        for await (const chunk of source) {
          onBytes?.(chunk.length);
          yield chunk;
        }
      },
      createWriteStream(filePath, { flags: 'wx' }),
      { signal },
    );
  }

  async readObjectStart(objectKey: string, byteLength: number): Promise<Uint8Array> {
    const response = await this.getObject(objectKey, `bytes=0-${byteLength - 1}`);

    if (!response.Body) {
      throw new Error('R2 không trả về nội dung object.');
    }

    return response.Body.transformToByteArray();
  }

  async readObject(objectKey: string): Promise<Uint8Array> {
    const response = await this.getObject(objectKey);

    if (!response.Body) {
      throw new Error('R2 không trả về nội dung object.');
    }

    return response.Body.transformToByteArray();
  }

  // Chỉ gửi GET khi stream được đọc lần đầu: ZIP nhiều tệp không mở sẵn mọi kết nối tới R2.
  openObjectStream(objectKey: string): Readable {
    const stream = Readable.from(this.readObjectChunks(objectKey), { objectMode: false });
    stream.on('error', (error: Error) => this.logLateReadError(error));
    return stream;
  }

  async uploadFile(options: UploadFileOptions): Promise<void> {
    const fileStats = await stat(options.filePath);
    const body = createReadStream(options.filePath);

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.config.bucket,
          Key: options.objectKey,
          Body: body,
          ContentLength: fileStats.size,
          ContentType: options.contentType,
        }),
      );
    } finally {
      body.destroy();
    }
  }

  async createMultipartUpload(objectKey: string, contentType: string): Promise<string> {
    const response = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.config.bucket,
        Key: objectKey,
        ContentType: contentType,
      }),
    );

    if (!response.UploadId) {
      throw new Error('R2 không trả về UploadId cho multipart upload.');
    }

    return response.UploadId;
  }

  async createPresignedUploadPartUrl(
    objectKey: string,
    uploadId: string,
    partNumber: number,
  ): Promise<PresignedUrlResult> {
    const expiresIn = this.config.presignedUrlTtlSeconds;
    const command = new UploadPartCommand({
      Bucket: this.config.bucket,
      Key: objectKey,
      UploadId: uploadId,
      PartNumber: partNumber,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn });

    return { url, expiresIn };
  }

  async listParts(objectKey: string, uploadId: string): Promise<StoredPart[]> {
    const parts: StoredPart[] = [];
    let partNumberMarker: string | undefined;

    do {
      const response = await this.client.send(
        new ListPartsCommand({
          Bucket: this.config.bucket,
          Key: objectKey,
          UploadId: uploadId,
          PartNumberMarker: partNumberMarker,
        }),
      );

      for (const part of response.Parts ?? []) {
        if (part.PartNumber !== undefined && part.Size !== undefined && part.ETag) {
          parts.push({ partNumber: part.PartNumber, sizeBytes: part.Size, etag: part.ETag });
        }
      }

      partNumberMarker = response.IsTruncated ? response.NextPartNumberMarker : undefined;
    } while (partNumberMarker);

    return parts;
  }

  async completeMultipartUpload(
    objectKey: string,
    uploadId: string,
    parts: StoredPart[],
  ): Promise<void> {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.config.bucket,
        Key: objectKey,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: [...parts]
            .sort((left, right) => left.partNumber - right.partNumber)
            .map((part) => ({ PartNumber: part.partNumber, ETag: part.etag })),
        },
      }),
    );
  }

  async abortMultipartUpload(objectKey: string, uploadId: string): Promise<void> {
    try {
      await this.client.send(
        new AbortMultipartUploadCommand({
          Bucket: this.config.bucket,
          Key: objectKey,
          UploadId: uploadId,
        }),
      );
    } catch (error) {
      // Phiên đã bị hủy hoặc R2 đã tự dọn thì coi như hủy xong.
      if (!(error instanceof S3ServiceException && error.name === 'NoSuchUpload')) {
        throw error;
      }
    }
  }

  // API chỉ nhận UUID nên phải tìm lại các tệp đã tạo trước khi đổi tiền tố R2.
  async resolveObjectKey(objectKey: string): Promise<string> {
    if ((await this.getObjectSize(objectKey)) !== null) {
      return objectKey;
    }

    return objectKey.replace(/^video-editor\//, 'video-editor-demo/');
  }

  async getObjectSize(objectKey: string): Promise<number | null> {
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: this.config.bucket, Key: objectKey }),
      );

      return response.ContentLength ?? null;
    } catch (error) {
      if (isMissingObjectError(error)) {
        return null;
      }

      throw error;
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: objectKey }));
  }

  async getBucketCorsRules(): Promise<CORSRule[]> {
    try {
      const response = await this.client.send(
        new GetBucketCorsCommand({ Bucket: this.config.bucket }),
      );

      return response.CORSRules ?? [];
    } catch (error) {
      if (isMissingCorsError(error)) {
        return [];
      }

      throw error;
    }
  }

  async putBucketCorsRules(rules: CORSRule[]): Promise<void> {
    await this.client.send(
      new PutBucketCorsCommand({
        Bucket: this.config.bucket,
        CORSConfiguration: { CORSRules: rules },
      }),
    );
  }

  /*
   * Bên đọc (pipeline, transformToByteArray, archiver) chỉ nghe lỗi trong lúc đang đọc. Kết nối R2 bị ngắt
   * sau đó vẫn phát 'error' và làm sập cả tiến trình nếu không ai nghe, nên luôn gắn sẵn một bộ nghe.
   */
  private async getObject(objectKey: string, range?: string) {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.config.bucket, Key: objectKey, Range: range }),
    );

    if (response.Body instanceof Readable) {
      response.Body.on('error', (error: Error) => this.logLateReadError(error));
    }

    return response;
  }

  private logLateReadError(error: Error): void {
    // Lỗi SDK có thể kèm URL ký tạm nên chỉ ghi mã lỗi.
    const code = (error as NodeJS.ErrnoException).code ?? error.name;
    this.logger.warn(`Kết nối đọc R2 bị ngắt (${code})`);
  }

  private async *readObjectChunks(objectKey: string): AsyncGenerator<Buffer> {
    const response = await this.getObject(objectKey);

    if (!response.Body || !(response.Body instanceof Readable)) {
      throw new Error('R2 không trả về stream cho tệp media.');
    }

    yield* response.Body;
  }

  private async sign(
    command: GetObjectCommand | PutObjectCommand,
    signableHeaders?: Set<string>,
  ): Promise<PresignedUrlResult> {
    const expiresIn = this.config.presignedUrlTtlSeconds;
    const url = await getSignedUrl(this.client, command, { expiresIn, signableHeaders });

    return { url, expiresIn };
  }
}
