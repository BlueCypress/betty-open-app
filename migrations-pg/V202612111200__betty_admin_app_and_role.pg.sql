-- ============================================================================
-- Betty Local Open App — PostgreSQL counterpart for V202612111200__betty_admin_app_and_role.sql
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('betty_client')
-- ============================================================================

SET standard_conforming_strings = on;

-- 1. Betty Administrator role (supplementary; not auto-assigned)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."Role" WHERE "ID" = 'D389CAEC-B317-4D81-9CA4-C0050EF70BE5') THEN
        INSERT INTO "${mjSchema}"."Role" ("ID", "Name", "Description")
        VALUES (
            'D389CAEC-B317-4D81-9CA4-C0050EF70BE5',
            'Betty Administrator',
            'Supplementary role for administering Betty Local Open App data-sharing and delegated-agent policy settings in Betty Admin.'
        );
    END IF;
END $$;

-- 2. Betty Admin MJ Application
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."Application" WHERE "ID" = '1CDEB91B-407E-4F10-9A5E-3D62C0764865') THEN
        INSERT INTO "${mjSchema}"."Application" (
            "ID", "Name", "Description", "Icon", "Color",
            "DefaultForNewUser", "DefaultSequence", "Status",
            "NavigationStyle", "HideNavBarIconWhenActive", "Path",
            "AutoUpdatePath", "SchemaAutoAddNewEntities", "DefaultNavItems"
        )
        VALUES (
            '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
            'Betty Admin',
            'Configure Betty Local data-sharing policy, delegated agent allowlist, and connection status.',
            'fa-solid fa-book-open',
            '#264FAF',
            FALSE,
            92,
            'Active',
            'App Switcher',
            FALSE,
            'betty-admin',
            FALSE,
            '${flyway:defaultSchema}',
            '[{"Label":"Settings","Icon":"fa-solid fa-gear","ResourceType":"Custom","DriverClass":"BettyAdminSettingsResource","Status":"Active","isDefault":true}]'
        );
    END IF;
END $$;

-- 3. ApplicationRole grants: Betty Administrator + Developer
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "${mjSchema}"."ApplicationRole"
        WHERE "ApplicationID" = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
          AND "RoleID" = 'D389CAEC-B317-4D81-9CA4-C0050EF70BE5'
    ) THEN
        INSERT INTO "${mjSchema}"."ApplicationRole" ("ID", "ApplicationID", "RoleID", "CanAccess", "CanAdmin")
        VALUES (
            '21CC0A8C-5999-44F2-B7AD-283ED89FEBFF',
            '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
            'D389CAEC-B317-4D81-9CA4-C0050EF70BE5',
            TRUE,
            TRUE
        );
    END IF;
END $$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "${mjSchema}"."Role" WHERE "ID" = 'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E')
    AND NOT EXISTS (
        SELECT 1 FROM "${mjSchema}"."ApplicationRole"
        WHERE "ApplicationID" = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
          AND "RoleID" = 'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E'
    ) THEN
        INSERT INTO "${mjSchema}"."ApplicationRole" ("ID", "ApplicationID", "RoleID", "CanAccess", "CanAdmin")
        VALUES (
            '45C1235D-1B53-4A09-B6FD-78468846B371',
            '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
            'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E',
            TRUE,
            TRUE
        );
    END IF;
END $$;

-- 4. Link betty_client entities to Betty Admin application
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "${mjSchema}"."ApplicationEntity"
        WHERE "ApplicationID" = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
          AND "EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'
    ) THEN
        INSERT INTO "${mjSchema}"."ApplicationEntity" ("ApplicationID", "EntityID", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt")
        VALUES (
            '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
            'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
            (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."ApplicationEntity" WHERE "ApplicationID" = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'),
            NOW() AT TIME ZONE 'UTC',
            NOW() AT TIME ZONE 'UTC'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "${mjSchema}"."ApplicationEntity"
        WHERE "ApplicationID" = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
          AND "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'
    ) THEN
        INSERT INTO "${mjSchema}"."ApplicationEntity" ("ApplicationID", "EntityID", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt")
        VALUES (
            '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
            '44F5D40A-3A35-4CFC-8CC1-697122641878',
            (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."ApplicationEntity" WHERE "ApplicationID" = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'),
            NOW() AT TIME ZONE 'UTC',
            NOW() AT TIME ZONE 'UTC'
        );
    END IF;
END $$;

-- 5. EntityPermission grants for Betty Administrator
INSERT INTO "${mjSchema}"."EntityPermission"
    ("EntityID", "RoleID", "Type", "CanRead", "CanCreate", "CanUpdate", "CanDelete", "__mj_CreatedAt", "__mj_UpdatedAt")
SELECT v.entity_id::uuid, v.role_id::uuid, 'Allow', v.can_read, v.can_create, v.can_update, v.can_delete, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    ('EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', 'D389CAEC-B317-4D81-9CA4-C0050EF70BE5', TRUE, TRUE, TRUE, TRUE),
    ('44F5D40A-3A35-4CFC-8CC1-697122641878', 'D389CAEC-B317-4D81-9CA4-C0050EF70BE5', TRUE, FALSE, FALSE, FALSE)
) AS v(entity_id, role_id, can_read, can_create, can_update, can_delete)
WHERE NOT EXISTS (
    SELECT 1 FROM "${mjSchema}"."EntityPermission" ep
    WHERE ep."EntityID" = v.entity_id::uuid AND ep."RoleID" = v.role_id::uuid AND ep."Type" = 'Allow'
);
