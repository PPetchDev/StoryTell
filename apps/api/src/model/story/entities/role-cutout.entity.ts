import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import type { Relation } from 'typeorm';

import type { RoleEntity } from './role.entity.js';

/**
 * The Role's picture with its background taken away (.scratch/role-image-cutout/spec.md): the
 * user's line with no face on the Visual novel stage. In a table of its own, as a Reference image's
 * cut-out is, so a Role autosave never touches it. Current only while `cutFrom` is the Role's
 * picture; the file is deleted when the picture is replaced or cleared and by Story deletion.
 */
@Entity('role_cutout')
export class RoleCutoutEntity {
    @PrimaryColumn({ name: 'role_id', type: 'integer' })
    roleId: number;

    @OneToOne('RoleEntity', 'cutout', { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'role_id' })
    role: Relation<RoleEntity>;

    @Column({ name: 'image_path', type: 'text' })
    imagePath: string;

    /** The Role picture path it was cut from. */
    @Column({ name: 'cut_from', type: 'text' })
    cutFrom: string;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;
}
