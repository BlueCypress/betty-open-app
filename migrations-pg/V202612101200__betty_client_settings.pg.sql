-- ============================================================================
-- Betty Client Open App — PostgreSQL counterpart for V202612101200__betty_client_settings.sql
--
-- Includes hand-written DDL + inline native PostgreSQL CodeGen metadata, views,
-- CRUD functions, update triggers, and role-guarded GRANTs so mj app install
-- works standalone on PostgreSQL 13+ (non-superuser roles included) with zero
-- deploy-time CodeGen.
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('betty_client')
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS "${flyway:defaultSchema}";
SET standard_conforming_strings = on;

CREATE TABLE "${flyway:defaultSchema}"."Setting" (
    "ID" UUID NOT NULL DEFAULT gen_random_uuid(),
    "Key" VARCHAR(100) NOT NULL,
    "Value" TEXT NULL,
    "Description" VARCHAR(500) NULL,
    CONSTRAINT "PK_betty_client_Setting" PRIMARY KEY ("ID"),
    CONSTRAINT "UQ_betty_client_Setting_Key" UNIQUE ("Key"),
    CONSTRAINT "CK_betty_client_Setting_DataSharingLevel" CHECK (
        "Key" <> 'dataSharingLevel'
        OR "Value" IS NULL
        OR "Value" IN ('none', 'local-read-only')
    )
);

COMMENT ON TABLE "${flyway:defaultSchema}"."Setting" IS
    'Org-wide policy settings for the Betty Local Open App (e.g. local data read opt-in, data sharing level, delegated agent allowlist).';
COMMENT ON COLUMN "${flyway:defaultSchema}"."Setting"."Key" IS
    'Unique setting key (e.g. allowLocalDataReads, dataSharingLevel, allowedDelegatedAgents).';
COMMENT ON COLUMN "${flyway:defaultSchema}"."Setting"."Value" IS
    'Serialized setting value (boolean string, enum string, or JSON array).';
COMMENT ON COLUMN "${flyway:defaultSchema}"."Setting"."Description" IS
    'Human-readable explanation of what this policy setting controls.';

CREATE TABLE "${flyway:defaultSchema}"."ConversationThread" (
    "ID" UUID NOT NULL DEFAULT gen_random_uuid(),
    "UserID" UUID NOT NULL,
    "MJConversationID" UUID NOT NULL,
    "BranchKey" VARCHAR(128) NOT NULL,
    "BettyConversationID" VARCHAR(128) NOT NULL,
    CONSTRAINT "PK_betty_client_ConversationThread" PRIMARY KEY ("ID"),
    CONSTRAINT "UQ_betty_client_ConversationThread_Branch" UNIQUE ("UserID", "MJConversationID", "BranchKey")
);

COMMENT ON TABLE "${flyway:defaultSchema}"."ConversationThread" IS
    'Maps a user-scoped local MJ conversation and active message branch to its corresponding remote Betty Cloud conversation ID so regenerations and edits never desync remote history.';
COMMENT ON COLUMN "${flyway:defaultSchema}"."ConversationThread"."UserID" IS
    'Owner MJ: Users ID for this conversation thread mapping; enforces strict per-user isolation.';
COMMENT ON COLUMN "${flyway:defaultSchema}"."ConversationThread"."MJConversationID" IS
    'Primary key of the local MJ: Conversations record.';
COMMENT ON COLUMN "${flyway:defaultSchema}"."ConversationThread"."BranchKey" IS
    'Deterministic hash of the live, on-branch ancestor message lineage in MJ Explorer.';
COMMENT ON COLUMN "${flyway:defaultSchema}"."ConversationThread"."BettyConversationID" IS
    'Remote Betty Cloud conversationId returned by POST /betty/v1/messages for this branch.';

-- Seed strictly fail-closed defaults on fresh install (Option B).
INSERT INTO "${flyway:defaultSchema}"."Setting" ("ID", "Key", "Value", "Description")
VALUES
    (
        '72dcc062-c415-4bb8-8206-e5f25a0ff26a',
        'allowLocalDataReads',
        'false',
        'Opt-in switch controlling whether Betty Local may call local MJ data tools (Scoped Search, Get Record). Defaults to false.'
    ),
    (
        'c67d661a-3793-49f3-be92-5143fbb379be',
        'dataSharingLevel',
        'none',
        'Controls whether Betty Local may access local MJ database rows: none (default, KB + artifacts only) or local-read-only.'
    ),
    (
        'caea3a92-d5df-44c6-8344-ed0ac6486be2',
        'allowedDelegatedAgents',
        '[]',
        'JSON array of local MJ agent names that Betty Local is permitted to invoke via Execute Agent or handoff. Empty by default so row-reading agents like Query Builder cannot bypass local data controls.'
    )
ON CONFLICT ("Key") DO NOTHING;

-- ============================================================================
-- MemberJunction CodeGen Output — PostgreSQL Native Parity
-- Entities: Betty Client: Settings, Betty Client: Conversation Threads
-- ============================================================================

INSERT INTO "${mjSchema}"."Entity" (
    "ID", "Name", "DisplayName", "Description", "NameSuffix",
    "BaseTable", "BaseView", "SchemaName",
    "IncludeInAPI", "AllowUserSearchAPI", "AllowCaching",
    "TrackRecordChanges", "AuditRecordAccess", "AuditViewRuns",
    "AllowAllRowsAPI", "AllowCreateAPI", "AllowUpdateAPI", "AllowDeleteAPI",
    "UserViewMaxRows", "__mj_CreatedAt", "__mj_UpdatedAt"
)
VALUES
    (
        'edffd26b-677c-4ca3-bdfd-cabf874f6cdc',
        'Betty Client: Settings',
        'Settings',
        'Org-wide policy settings for the Betty Local Open App (e.g. local data read opt-in, data sharing level, delegated agent allowlist).',
        NULL,
        'Setting',
        'vwSettings',
        '${flyway:defaultSchema}',
        TRUE, TRUE, FALSE,
        TRUE, FALSE, FALSE,
        FALSE, TRUE, TRUE, TRUE,
        1000, NOW(), NOW()
    ),
    (
        '44f5d40a-3a35-4cfc-8cc1-697122641878',
        'Betty Client: Conversation Threads',
        'Conversation Threads',
        'Maps a user-scoped local MJ conversation and active message branch to its corresponding remote Betty Cloud conversation ID so regenerations and edits never desync remote history.',
        NULL,
        'ConversationThread',
        'vwConversationThreads',
        '${flyway:defaultSchema}',
        TRUE, TRUE, FALSE,
        TRUE, FALSE, FALSE,
        FALSE, TRUE, TRUE, TRUE,
        1000, NOW(), NOW()
    )
ON CONFLICT ("ID") DO NOTHING;

-- Entity permissions (Setting: UI read-only, Developer/Integration full CRUD;
-- ConversationThread: NO UI permission so users cannot read other users' threads via GraphQL)
INSERT INTO "${mjSchema}"."EntityPermission"
    ("EntityID", "RoleID", "Type", "CanRead", "CanCreate", "CanUpdate", "CanDelete", "__mj_CreatedAt", "__mj_UpdatedAt")
SELECT v.entity_id::uuid, v.role_id::uuid, 'Allow', v.can_read, v.can_create, v.can_update, v.can_delete, NOW(), NOW()
FROM (VALUES
    ('edffd26b-677c-4ca3-bdfd-cabf874f6cdc', 'E0AFCCEC-6A37-EF11-86D4-000D3A4E707E', TRUE, FALSE, FALSE, FALSE),
    ('edffd26b-677c-4ca3-bdfd-cabf874f6cdc', 'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E', TRUE, TRUE, TRUE, TRUE),
    ('edffd26b-677c-4ca3-bdfd-cabf874f6cdc', 'DFAFCCEC-6A37-EF11-86D4-000D3A4E707E', TRUE, TRUE, TRUE, TRUE),
    ('44f5d40a-3a35-4cfc-8cc1-697122641878', 'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E', TRUE, TRUE, TRUE, TRUE),
    ('44f5d40a-3a35-4cfc-8cc1-697122641878', 'DFAFCCEC-6A37-EF11-86D4-000D3A4E707E', TRUE, TRUE, TRUE, TRUE)
) AS v(entity_id, role_id, can_read, can_create, can_update, can_delete)
WHERE NOT EXISTS (
    SELECT 1 FROM "${mjSchema}"."EntityPermission" ep
    WHERE ep."EntityID" = v.entity_id::uuid AND ep."RoleID" = v.role_id::uuid AND ep."Type" = 'Allow'
);

-- MJ audit timestamp columns (TIMESTAMPTZ defaults strictly use NOW())
ALTER TABLE "${flyway:defaultSchema}"."Setting"
    ADD COLUMN "__mj_CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN "__mj_UpdatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE "${flyway:defaultSchema}"."ConversationThread"
    ADD COLUMN "__mj_CreatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN "__mj_UpdatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- EntityField metadata (13 fields across both entities; string columns use MJ canonical 'nvarchar' so SQLMaxLength divides byte-length by 2)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '09e42ffb-cdf8-4a21-99e2-b3aea11f68f2' OR ("EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND "Name" = 'ID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      '09e42ffb-cdf8-4a21-99e2-b3aea11f68f2',
      '44F5D40A-3A35-4CFC-8CC1-697122641878',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
      'ID', 'ID', NULL,
      'uniqueidentifier', 16, 0, 0, FALSE, 'gen_random_uuid()',
      FALSE, FALSE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      FALSE, TRUE, TRUE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'd2abb625-971a-4976-9aea-511ba197b10f' OR ("EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND "Name" = 'UserID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      'd2abb625-971a-4976-9aea-511ba197b10f',
      '44F5D40A-3A35-4CFC-8CC1-697122641878',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
      'UserID', 'User ID', 'Owner MJ: Users ID for this conversation thread mapping; enforces strict per-user isolation.',
      'uniqueidentifier', 16, 0, 0, FALSE, NULL,
      FALSE, TRUE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '74b212a2-466d-4be7-88e8-373de5569efe' OR ("EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND "Name" = 'MJConversationID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      '74b212a2-466d-4be7-88e8-373de5569efe',
      '44F5D40A-3A35-4CFC-8CC1-697122641878',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
      'MJConversationID', 'MJ Conversation ID', 'Primary key of the local MJ: Conversations record.',
      'uniqueidentifier', 16, 0, 0, FALSE, NULL,
      FALSE, TRUE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '4a26459b-bb6d-41cd-a521-ff9d1c51973f' OR ("EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND "Name" = 'BranchKey')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      '4a26459b-bb6d-41cd-a521-ff9d1c51973f',
      '44F5D40A-3A35-4CFC-8CC1-697122641878',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
      'BranchKey', 'Branch Key', 'Deterministic hash of the live, on-branch ancestor message lineage in MJ Explorer.',
      'nvarchar', 256, 0, 0, FALSE, NULL,
      FALSE, TRUE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '641c715c-2216-4635-9901-8df21fec6d45' OR ("EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND "Name" = 'BettyConversationID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      '641c715c-2216-4635-9901-8df21fec6d45',
      '44F5D40A-3A35-4CFC-8CC1-697122641878',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
      'BettyConversationID', 'Betty Conversation ID', 'Remote Betty Cloud conversationId returned by POST /betty/v1/messages for this branch.',
      'nvarchar', 256, 0, 0, FALSE, NULL,
      FALSE, TRUE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'f2c8730e-556d-41ca-9691-272f7c49f1b6' OR ("EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND "Name" = '__mj_CreatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      'f2c8730e-556d-41ca-9691-272f7c49f1b6',
      '44F5D40A-3A35-4CFC-8CC1-697122641878',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
      '__mj_CreatedAt', 'Created At', NULL,
      'datetimeoffset', 10, 34, 7, FALSE, 'now()',
      FALSE, FALSE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'b3d9fc61-15c4-4832-9e60-c2279afd13b6' OR ("EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND "Name" = '__mj_UpdatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      'b3d9fc61-15c4-4832-9e60-c2279afd13b6',
      '44F5D40A-3A35-4CFC-8CC1-697122641878',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
      '__mj_UpdatedAt', 'Updated At', NULL,
      'datetimeoffset', 10, 34, 7, FALSE, 'now()',
      FALSE, FALSE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      FALSE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'b34b7296-b07d-48da-aad6-6d534e23da11' OR ("EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND "Name" = 'ID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      'b34b7296-b07d-48da-aad6-6d534e23da11',
      'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
      'ID', 'ID', NULL,
      'uniqueidentifier', 16, 0, 0, FALSE, 'gen_random_uuid()',
      FALSE, FALSE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      FALSE, TRUE, TRUE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'fbafd60d-56d8-4dfd-8140-512164b99d40' OR ("EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND "Name" = 'Key')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      'fbafd60d-56d8-4dfd-8140-512164b99d40',
      'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
      'Key', 'Key', 'Unique setting key (e.g. allowLocalDataReads, dataSharingLevel, allowedDelegatedAgents).',
      'nvarchar', 200, 0, 0, FALSE, NULL,
      FALSE, TRUE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, TRUE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '63ae9df2-ab42-464e-bd59-2b980c8bb0f1' OR ("EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND "Name" = 'Value')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      '63ae9df2-ab42-464e-bd59-2b980c8bb0f1',
      'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
      'Value', 'Value', 'Serialized setting value (boolean string, enum string, or JSON array).',
      'nvarchar', -1, 0, 0, TRUE, NULL,
      FALSE, TRUE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'ec6d72a3-7962-4791-9c67-99a9547e7116' OR ("EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND "Name" = 'Description')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      'ec6d72a3-7962-4791-9c67-99a9547e7116',
      'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
      'Description', 'Description', 'Human-readable explanation of what this policy setting controls.',
      'nvarchar', 1000, 0, 0, TRUE, NULL,
      FALSE, TRUE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '47b55eb1-e07e-46f1-9cdd-2eb8a10f4de7' OR ("EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND "Name" = '__mj_CreatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      '47b55eb1-e07e-46f1-9cdd-2eb8a10f4de7',
      'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
      '__mj_CreatedAt', 'Created At', NULL,
      'datetimeoffset', 10, 34, 7, FALSE, 'now()',
      FALSE, FALSE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      TRUE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '0e1f7c1f-9c5a-4867-bc52-cf762f5d6654' OR ("EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND "Name" = '__mj_UpdatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" (
      "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description",
      "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue",
      "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
      "RelatedEntityID", "RelatedEntityFieldName", "IsNameField",
      "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView",
      "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType",
      "__mj_CreatedAt", "__mj_UpdatedAt"
    ) VALUES (
      '0e1f7c1f-9c5a-4867-bc52-cf762f5d6654',
      'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
      (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "${mjSchema}"."EntityField" WHERE "EntityID" = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
      '__mj_UpdatedAt', 'Updated At', NULL,
      'datetimeoffset', 10, 34, 7, FALSE, 'now()',
      FALSE, FALSE, FALSE, FALSE,
      NULL, NULL, FALSE,
      FALSE, FALSE,
      FALSE, FALSE, FALSE, 'Search',
      NOW(), NOW()
    );
  END IF;
END $$;

-- Base Views
CREATE OR REPLACE VIEW "${flyway:defaultSchema}"."vwSettings" AS
SELECT s.* FROM "${flyway:defaultSchema}"."Setting" AS s;

CREATE OR REPLACE VIEW "${flyway:defaultSchema}"."vwConversationThreads" AS
SELECT c.* FROM "${flyway:defaultSchema}"."ConversationThread" AS c;

-- CRUD Functions & Triggers for Setting
CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."spCreateSetting"(
    p_id UUID DEFAULT NULL,
    p_key VARCHAR(100) DEFAULT NULL,
    p_value_clear BOOLEAN DEFAULT FALSE,
    p_value TEXT DEFAULT NULL,
    p_description_clear BOOLEAN DEFAULT FALSE,
    p_description VARCHAR(500) DEFAULT NULL
) RETURNS SETOF "${flyway:defaultSchema}"."vwSettings" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "${flyway:defaultSchema}"."Setting" ("ID", "Key", "Value", "Description")
    VALUES (
        v_new_id,
        p_key,
        CASE WHEN p_value_clear = TRUE THEN NULL ELSE COALESCE(p_value, NULL) END,
        CASE WHEN p_description_clear = TRUE THEN NULL ELSE COALESCE(p_description, NULL) END
    );
    RETURN QUERY SELECT * FROM "${flyway:defaultSchema}"."vwSettings" WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."spUpdateSetting"(
    p_id UUID,
    p_key VARCHAR(100) DEFAULT NULL,
    p_value_clear BOOLEAN DEFAULT FALSE,
    p_value TEXT DEFAULT NULL,
    p_description_clear BOOLEAN DEFAULT FALSE,
    p_description VARCHAR(500) DEFAULT NULL
) RETURNS SETOF "${flyway:defaultSchema}"."vwSettings" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "${flyway:defaultSchema}"."Setting"
    SET
        "Key" = COALESCE(p_key, "Key"),
        "Value" = CASE WHEN p_value_clear = TRUE THEN NULL ELSE COALESCE(p_value, "Value") END,
        "Description" = CASE WHEN p_description_clear = TRUE THEN NULL ELSE COALESCE(p_description, "Description") END
    WHERE "ID" = p_id;
    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
    IF v_updated_count = 0 THEN
        RETURN;
    END IF;
    RETURN QUERY SELECT * FROM "${flyway:defaultSchema}"."vwSettings" WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."fn_trg_update_setting"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_setting" ON "${flyway:defaultSchema}"."Setting";
CREATE TRIGGER "trg_update_setting"
BEFORE UPDATE ON "${flyway:defaultSchema}"."Setting"
FOR EACH ROW EXECUTE FUNCTION "${flyway:defaultSchema}"."fn_trg_update_setting"();

CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."spDeleteSetting"(p_id UUID)
RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN
    DELETE FROM "${flyway:defaultSchema}"."Setting" WHERE "ID" = p_id;
    GET DIAGNOSTICS v_affected_count = ROW_COUNT;
    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;

-- CRUD Functions & Triggers for ConversationThread
CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."spCreateConversationThread"(
    p_id UUID DEFAULT NULL,
    p_userid UUID DEFAULT NULL,
    p_mjconversationid UUID DEFAULT NULL,
    p_branchkey VARCHAR(128) DEFAULT NULL,
    p_bettyconversationid VARCHAR(128) DEFAULT NULL
) RETURNS SETOF "${flyway:defaultSchema}"."vwConversationThreads" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "${flyway:defaultSchema}"."ConversationThread" ("ID", "UserID", "MJConversationID", "BranchKey", "BettyConversationID")
    VALUES (v_new_id, p_userid, p_mjconversationid, p_branchkey, p_bettyconversationid);
    RETURN QUERY SELECT * FROM "${flyway:defaultSchema}"."vwConversationThreads" WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."spUpdateConversationThread"(
    p_id UUID,
    p_userid UUID DEFAULT NULL,
    p_mjconversationid UUID DEFAULT NULL,
    p_branchkey VARCHAR(128) DEFAULT NULL,
    p_bettyconversationid VARCHAR(128) DEFAULT NULL
) RETURNS SETOF "${flyway:defaultSchema}"."vwConversationThreads" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "${flyway:defaultSchema}"."ConversationThread"
    SET
        "UserID" = COALESCE(p_userid, "UserID"),
        "MJConversationID" = COALESCE(p_mjconversationid, "MJConversationID"),
        "BranchKey" = COALESCE(p_branchkey, "BranchKey"),
        "BettyConversationID" = COALESCE(p_bettyconversationid, "BettyConversationID")
    WHERE "ID" = p_id;
    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
    IF v_updated_count = 0 THEN
        RETURN;
    END IF;
    RETURN QUERY SELECT * FROM "${flyway:defaultSchema}"."vwConversationThreads" WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."fn_trg_update_conversationthread"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_conversationthread" ON "${flyway:defaultSchema}"."ConversationThread";
CREATE TRIGGER "trg_update_conversationthread"
BEFORE UPDATE ON "${flyway:defaultSchema}"."ConversationThread"
FOR EACH ROW EXECUTE FUNCTION "${flyway:defaultSchema}"."fn_trg_update_conversationthread"();

CREATE OR REPLACE FUNCTION "${flyway:defaultSchema}"."spDeleteConversationThread"(p_id UUID)
RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN
    DELETE FROM "${flyway:defaultSchema}"."ConversationThread" WHERE "ID" = p_id;
    GET DIAGNOSTICS v_affected_count = ROW_COUNT;
    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- PostgreSQL Role Grants & Least-Privilege Revokes (cdp_UI, cdp_Developer, cdp_Integration)
-- Matches MJ 6.3 PostgreSQLCodeGenProvider SECURITY INVOKER grant contract so
-- non-superuser MJAPI PostgreSQL connections succeed cleanly.
-- ============================================================================

REVOKE ALL ON TABLE "${flyway:defaultSchema}"."Setting" FROM PUBLIC;
REVOKE ALL ON TABLE "${flyway:defaultSchema}"."ConversationThread" FROM PUBLIC;
REVOKE ALL ON TABLE "${flyway:defaultSchema}"."vwSettings" FROM PUBLIC;
REVOKE ALL ON TABLE "${flyway:defaultSchema}"."vwConversationThreads" FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spCreateSetting"(UUID, VARCHAR, BOOLEAN, TEXT, BOOLEAN, VARCHAR) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spUpdateSetting"(UUID, VARCHAR, BOOLEAN, TEXT, BOOLEAN, VARCHAR) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spDeleteSetting"(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spCreateConversationThread"(UUID, UUID, UUID, VARCHAR, VARCHAR) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spUpdateConversationThread"(UUID, UUID, UUID, VARCHAR, VARCHAR) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spDeleteConversationThread"(UUID) FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'cdp_UI') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA "${flyway:defaultSchema}" TO "cdp_UI"';
        EXECUTE 'GRANT SELECT ON "${flyway:defaultSchema}"."vwSettings" TO "cdp_UI"';
        EXECUTE 'REVOKE ALL ON "${flyway:defaultSchema}"."vwConversationThreads" FROM "cdp_UI"';
        EXECUTE 'REVOKE ALL ON TABLE "${flyway:defaultSchema}"."ConversationThread" FROM "cdp_UI"';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'cdp_Developer') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA "${flyway:defaultSchema}" TO "cdp_Developer"';
        EXECUTE 'GRANT SELECT ON "${flyway:defaultSchema}"."vwSettings" TO "cdp_Developer"';
        EXECUTE 'GRANT SELECT ON "${flyway:defaultSchema}"."vwConversationThreads" TO "cdp_Developer"';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "${flyway:defaultSchema}"."Setting" TO "cdp_Developer"';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "${flyway:defaultSchema}"."ConversationThread" TO "cdp_Developer"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spCreateSetting"(UUID, VARCHAR, BOOLEAN, TEXT, BOOLEAN, VARCHAR) TO "cdp_Developer"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spUpdateSetting"(UUID, VARCHAR, BOOLEAN, TEXT, BOOLEAN, VARCHAR) TO "cdp_Developer"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spDeleteSetting"(UUID) TO "cdp_Developer"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spCreateConversationThread"(UUID, UUID, UUID, VARCHAR, VARCHAR) TO "cdp_Developer"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spUpdateConversationThread"(UUID, UUID, UUID, VARCHAR, VARCHAR) TO "cdp_Developer"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spDeleteConversationThread"(UUID) TO "cdp_Developer"';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'cdp_Integration') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA "${flyway:defaultSchema}" TO "cdp_Integration"';
        EXECUTE 'GRANT SELECT ON "${flyway:defaultSchema}"."vwSettings" TO "cdp_Integration"';
        EXECUTE 'GRANT SELECT ON "${flyway:defaultSchema}"."vwConversationThreads" TO "cdp_Integration"';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "${flyway:defaultSchema}"."Setting" TO "cdp_Integration"';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "${flyway:defaultSchema}"."ConversationThread" TO "cdp_Integration"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spCreateSetting"(UUID, VARCHAR, BOOLEAN, TEXT, BOOLEAN, VARCHAR) TO "cdp_Integration"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spUpdateSetting"(UUID, VARCHAR, BOOLEAN, TEXT, BOOLEAN, VARCHAR) TO "cdp_Integration"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spDeleteSetting"(UUID) TO "cdp_Integration"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spCreateConversationThread"(UUID, UUID, UUID, VARCHAR, VARCHAR) TO "cdp_Integration"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spUpdateConversationThread"(UUID, UUID, UUID, VARCHAR, VARCHAR) TO "cdp_Integration"';
        EXECUTE 'GRANT EXECUTE ON FUNCTION "${flyway:defaultSchema}"."spDeleteConversationThread"(UUID) TO "cdp_Integration"';
    END IF;
END $$;
