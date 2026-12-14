import { CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

// Tệp nằm trong thư viện của dự án; một tệp có thể thuộc nhiều dự án.
@Entity('project_assets')
export class ProjectAssetEntity {
  @PrimaryColumn({ name: 'project_id', type: 'uuid' })
  projectId!: string;

  @PrimaryColumn({ name: 'asset_id', type: 'uuid' })
  assetId!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
