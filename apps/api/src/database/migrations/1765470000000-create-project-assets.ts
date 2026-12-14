import type { MigrationInterface, QueryRunner } from 'typeorm';

/*
 * Mỗi dự án có thư viện riêng; một tệp có thể nằm trong nhiều dự án (lấy từ dự án khác không cần tải lại).
 * Dữ liệu cũ: tệp gắn vào các dự án đang dùng nó trên timeline, tệp chưa dự án nào dùng thì gắn vào dự án
 * sửa gần nhất để không mất khỏi thư viện.
 */
export class CreateProjectAssets1765470000000 implements MigrationInterface {
  name = 'CreateProjectAssets1765470000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE project_assets (
        project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        asset_id uuid NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (project_id, asset_id)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX idx_project_assets_asset_id ON project_assets (asset_id)',
    );
    await queryRunner.query(`
      INSERT INTO project_assets (project_id, asset_id)
      SELECT project.id, asset.id
      FROM projects project
      JOIN assets asset ON jsonb_path_exists(
        project.timeline,
        '$.tracks[*].clips[*] ? (@.assetId == $assetId)',
        jsonb_build_object('assetId', asset.id::text)
      )
    `);
    await queryRunner.query(`
      INSERT INTO project_assets (project_id, asset_id)
      SELECT latest.id, asset.id
      FROM assets asset
      CROSS JOIN (SELECT id FROM projects ORDER BY updated_at DESC LIMIT 1) latest
      WHERE NOT EXISTS (SELECT 1 FROM project_assets link WHERE link.asset_id = asset.id)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE project_assets');
  }
}
