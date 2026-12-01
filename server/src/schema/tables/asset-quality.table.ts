import { Column, ForeignKeyColumn, Table, type Timestamp } from '@immich/sql-tools';
import { AssetTable } from 'src/schema/tables/asset.table.js';

@Table('asset_quality')
export class AssetQualityTable {
  @ForeignKeyColumn(() => AssetTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true })
  assetId!: string;

  /** NIMA aesthetic score [0, 1]; higher is better */
  @Column({ type: 'real', nullable: true })
  nimaScore!: number | null;

  /** Laplacian variance blur score; higher means sharper */
  @Column({ type: 'real', nullable: true })
  blurScore!: number | null;

  /** true if this asset is a near-duplicate of another (perceptual hash match) */
  @Column({ type: 'boolean', nullable: true })
  isDuplicate!: boolean | null;

  @Column({ type: 'timestamp with time zone', nullable: true })
  scoredAt!: Timestamp | null;
}
