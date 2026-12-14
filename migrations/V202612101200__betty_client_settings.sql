-- ============================================================================
-- Betty Client Open App — Policy settings and branch-safe conversation thread
-- mapping tables (betty_client.Setting, betty_client.ConversationThread).
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('betty_client')
--
-- Policy defaults are strictly fail-closed / opt-in:
--   * allowLocalDataReads    = 'false'
--   * dataSharingLevel       = 'none'
--   * allowedDelegatedAgents = '[]'
-- ============================================================================

SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

CREATE TABLE [${flyway:defaultSchema}].[Setting] (
    [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
    [Key] NVARCHAR(100) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL,
    [Value] NVARCHAR(MAX) COLLATE SQL_Latin1_General_CP1_CI_AS NULL,
    [Description] NVARCHAR(500) COLLATE SQL_Latin1_General_CP1_CI_AS NULL,
    CONSTRAINT [PK_betty_client_Setting] PRIMARY KEY CLUSTERED ([ID]),
    CONSTRAINT [UQ_betty_client_Setting_Key] UNIQUE ([Key]),
    CONSTRAINT [CK_betty_client_Setting_DataSharingLevel] CHECK (
        [Key] <> N'dataSharingLevel'
        OR [Value] IS NULL
        OR [Value] IN (N'none', N'local-read-only')
    )
);

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Org-wide policy settings for the Betty Local Open App (e.g. local data read opt-in, data sharing level, delegated agent allowlist).',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'Setting';

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Unique setting key (e.g. allowLocalDataReads, dataSharingLevel, allowedDelegatedAgents).',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'Setting',
    @level2type = N'COLUMN', @level2name = N'Key';

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Serialized setting value (boolean string, enum string, or JSON array).',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'Setting',
    @level2type = N'COLUMN', @level2name = N'Value';

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Human-readable explanation of what this policy setting controls.',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'Setting',
    @level2type = N'COLUMN', @level2name = N'Description';

CREATE TABLE [${flyway:defaultSchema}].[ConversationThread] (
    [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
    [UserID] UNIQUEIDENTIFIER NOT NULL,
    [MJConversationID] UNIQUEIDENTIFIER NOT NULL,
    [BranchKey] NVARCHAR(128) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL,
    [BettyConversationID] NVARCHAR(128) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL,
    CONSTRAINT [PK_betty_client_ConversationThread] PRIMARY KEY CLUSTERED ([ID]),
    CONSTRAINT [UQ_betty_client_ConversationThread_Branch] UNIQUE ([UserID], [MJConversationID], [BranchKey])
);

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Maps a user-scoped local MJ conversation and active message branch to its corresponding remote Betty Cloud conversation ID so regenerations and edits never desync remote history.',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'ConversationThread';

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Owner MJ: Users ID for this conversation thread mapping; enforces strict per-user isolation.',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'ConversationThread',
    @level2type = N'COLUMN', @level2name = N'UserID';

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Primary key of the local MJ: Conversations record.',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'ConversationThread',
    @level2type = N'COLUMN', @level2name = N'MJConversationID';

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Deterministic hash of the live, on-branch ancestor message lineage in MJ Explorer.',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'ConversationThread',
    @level2type = N'COLUMN', @level2name = N'BranchKey';

EXEC sp_addextendedproperty
    @name = N'MS_Description',
    @value = N'Remote Betty Cloud conversationId returned by POST /betty/v1/messages for this branch.',
    @level0type = N'SCHEMA', @level0name = N'${flyway:defaultSchema}',
    @level1type = N'TABLE',  @level1name = N'ConversationThread',
    @level2type = N'COLUMN', @level2name = N'BettyConversationID';

-- Seed fail-closed default policy settings with fixed UUIDs
INSERT INTO [${flyway:defaultSchema}].[Setting] ([ID], [Key], [Value], [Description])
VALUES
    (
        '72DCC062-C415-4BB8-8206-E5F25A0FF26A',
        N'allowLocalDataReads',
        N'false',
        N'Opt-in switch controlling whether Betty Local may call local MJ data tools (Scoped Search, Get Record). Defaults to false.'
    ),
    (
        'C67D661A-3793-49F3-BE92-5143FBB379BE',
        N'dataSharingLevel',
        N'none',
        N'Controls whether Betty Local may access local MJ database rows: none (default, KB + artifacts only) or local-read-only.'
    ),
    (
        'CAEA3A92-D5DF-44C6-8344-ED0AC6486BE2',
        N'allowedDelegatedAgents',
        N'[]',
        N'JSON array of local MJ agent names that Betty Local is permitted to invoke via Execute Agent or handoff. Empty by default so row-reading agents like Query Builder cannot bypass local data controls.'
    );

COMMIT TRANSACTION;



















































-- ============================================================================
-- MemberJunction CodeGen Output (DO NOT EDIT BY HAND)
-- Entities: Betty Client: Settings, Betty Client: Conversation Threads
-- Placeholders: ${mjSchema} -> MJ core schema (__mj), ${flyway:defaultSchema} -> betty_client
-- ============================================================================

/* SQL generated to create new entity Betty Client: Settings */

      INSERT INTO [${mjSchema}].[Entity] (
         [ID],
         [Name],
         [DisplayName],
         [Description],
         [NameSuffix],
         [BaseTable],
         [BaseView],
         [SchemaName],
         [IncludeInAPI],
         [AllowUserSearchAPI],
         [AllowCaching],
         [TrackRecordChanges],
         [AuditRecordAccess],
         [AuditViewRuns],
         [AllowAllRowsAPI],
         [AllowCreateAPI],
         [AllowUpdateAPI],
         [AllowDeleteAPI],
         [UserViewMaxRows]
         , [__mj_CreatedAt]
         , [__mj_UpdatedAt]
      )
      VALUES (
         'edffd26b-677c-4ca3-bdfd-cabf874f6cdc',
         'Betty Client: Settings',
         'Settings',
         'Org-wide policy settings for the Betty Local Open App (e.g. local data read opt-in, data sharing level, delegated agent allowlist).',
         NULL,
         'Setting',
         'vwSettings',
         '${flyway:defaultSchema}',
         1,
         1,
         0,
         1,
         0,
         0,
         0,
         1,
         1,
         1,
         1000
         , GETUTCDATE()
         , GETUTCDATE()
      );


/* SQL generated to add new permission for entity Betty Client: Settings for role UI */
INSERT INTO [${mjSchema}].[EntityPermission]
                ([EntityID], [RoleID], [Type], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt])
              SELECT CAST('edffd26b-677c-4ca3-bdfd-cabf874f6cdc' AS uniqueidentifier), CAST('E0AFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier), 'Allow', 1, 0, 0, 0, GETUTCDATE(), GETUTCDATE()
              WHERE NOT EXISTS (
                SELECT 1 FROM [${mjSchema}].[EntityPermission]
                WHERE [EntityID] = CAST('edffd26b-677c-4ca3-bdfd-cabf874f6cdc' AS uniqueidentifier) AND [RoleID] = CAST('E0AFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier) AND [Type] = 'Allow'
              );

/* SQL generated to add new permission for entity Betty Client: Settings for role Developer */
INSERT INTO [${mjSchema}].[EntityPermission]
                ([EntityID], [RoleID], [Type], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt])
              SELECT CAST('edffd26b-677c-4ca3-bdfd-cabf874f6cdc' AS uniqueidentifier), CAST('DEAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier), 'Allow', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE()
              WHERE NOT EXISTS (
                SELECT 1 FROM [${mjSchema}].[EntityPermission]
                WHERE [EntityID] = CAST('edffd26b-677c-4ca3-bdfd-cabf874f6cdc' AS uniqueidentifier) AND [RoleID] = CAST('DEAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier) AND [Type] = 'Allow'
              );

/* SQL generated to add new permission for entity Betty Client: Settings for role Integration */
INSERT INTO [${mjSchema}].[EntityPermission]
                ([EntityID], [RoleID], [Type], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt])
              SELECT CAST('edffd26b-677c-4ca3-bdfd-cabf874f6cdc' AS uniqueidentifier), CAST('DFAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier), 'Allow', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE()
              WHERE NOT EXISTS (
                SELECT 1 FROM [${mjSchema}].[EntityPermission]
                WHERE [EntityID] = CAST('edffd26b-677c-4ca3-bdfd-cabf874f6cdc' AS uniqueidentifier) AND [RoleID] = CAST('DFAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier) AND [Type] = 'Allow'
              );


/* SQL generated to create new entity Betty Client: Conversation Threads */

      INSERT INTO [${mjSchema}].[Entity] (
         [ID],
         [Name],
         [DisplayName],
         [Description],
         [NameSuffix],
         [BaseTable],
         [BaseView],
         [SchemaName],
         [IncludeInAPI],
         [AllowUserSearchAPI],
         [AllowCaching],
         [TrackRecordChanges],
         [AuditRecordAccess],
         [AuditViewRuns],
         [AllowAllRowsAPI],
         [AllowCreateAPI],
         [AllowUpdateAPI],
         [AllowDeleteAPI],
         [UserViewMaxRows]
         , [__mj_CreatedAt]
         , [__mj_UpdatedAt]
      )
      VALUES (
         '44f5d40a-3a35-4cfc-8cc1-697122641878',
         'Betty Client: Conversation Threads',
         'Conversation Threads',
         'Maps a local MJ conversation and active message branch to its corresponding remote Betty Cloud conversation ID so regenerations and edits never desync remote history.',
         NULL,
         'ConversationThread',
         'vwConversationThreads',
         '${flyway:defaultSchema}',
         1,
         1,
         0,
         1,
         0,
         0,
         0,
         1,
         1,
         1,
         1000
         , GETUTCDATE()
         , GETUTCDATE()
      );


/* ConversationThread intentionally grants NO UI-role permission so standard users cannot read other users' remote Betty thread IDs via GraphQL; BettyAskAction enforces ownership via MJ: Conversations and persists user-scoped rows server-side. */

/* SQL generated to add new permission for entity Betty Client: Conversation Threads for role Developer */
INSERT INTO [${mjSchema}].[EntityPermission]
                ([EntityID], [RoleID], [Type], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt])
              SELECT CAST('44f5d40a-3a35-4cfc-8cc1-697122641878' AS uniqueidentifier), CAST('DEAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier), 'Allow', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE()
              WHERE NOT EXISTS (
                SELECT 1 FROM [${mjSchema}].[EntityPermission]
                WHERE [EntityID] = CAST('44f5d40a-3a35-4cfc-8cc1-697122641878' AS uniqueidentifier) AND [RoleID] = CAST('DEAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier) AND [Type] = 'Allow'
              );

/* SQL generated to add new permission for entity Betty Client: Conversation Threads for role Integration */
INSERT INTO [${mjSchema}].[EntityPermission]
                ([EntityID], [RoleID], [Type], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt])
              SELECT CAST('44f5d40a-3a35-4cfc-8cc1-697122641878' AS uniqueidentifier), CAST('DFAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier), 'Allow', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE()
              WHERE NOT EXISTS (
                SELECT 1 FROM [${mjSchema}].[EntityPermission]
                WHERE [EntityID] = CAST('44f5d40a-3a35-4cfc-8cc1-697122641878' AS uniqueidentifier) AND [RoleID] = CAST('DFAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS uniqueidentifier) AND [Type] = 'Allow'
              );


/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ConversationThread */
ALTER TABLE [${flyway:defaultSchema}].[ConversationThread] ADD [__mj_CreatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ConversationThread */
UPDATE [${flyway:defaultSchema}].[ConversationThread] SET [__mj_CreatedAt] = GETUTCDATE() WHERE [__mj_CreatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ConversationThread */
ALTER TABLE [${flyway:defaultSchema}].[ConversationThread] ALTER COLUMN [__mj_CreatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ConversationThread */
ALTER TABLE [${flyway:defaultSchema}].[ConversationThread] ADD CONSTRAINT [DF_betty_client_ConversationThread___mj_CreatedAt] DEFAULT GETUTCDATE() FOR [__mj_CreatedAt];
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ConversationThread */
ALTER TABLE [${flyway:defaultSchema}].[ConversationThread] ADD [__mj_UpdatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ConversationThread */
UPDATE [${flyway:defaultSchema}].[ConversationThread] SET [__mj_UpdatedAt] = GETUTCDATE() WHERE [__mj_UpdatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ConversationThread */
ALTER TABLE [${flyway:defaultSchema}].[ConversationThread] ALTER COLUMN [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ConversationThread */
ALTER TABLE [${flyway:defaultSchema}].[ConversationThread] ADD CONSTRAINT [DF_betty_client_ConversationThread___mj_UpdatedAt] DEFAULT GETUTCDATE() FOR [__mj_UpdatedAt];
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD [__mj_CreatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
UPDATE [${flyway:defaultSchema}].[Setting] SET [__mj_CreatedAt] = GETUTCDATE() WHERE [__mj_CreatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ALTER COLUMN [__mj_CreatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD CONSTRAINT [DF_betty_client_Setting___mj_CreatedAt] DEFAULT GETUTCDATE() FOR [__mj_CreatedAt];
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD [__mj_UpdatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
UPDATE [${flyway:defaultSchema}].[Setting] SET [__mj_UpdatedAt] = GETUTCDATE() WHERE [__mj_UpdatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ALTER COLUMN [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD CONSTRAINT [DF_betty_client_Setting___mj_UpdatedAt] DEFAULT GETUTCDATE() FOR [__mj_UpdatedAt];
GO

/* SQL text to insert 12 new entity field(s) */

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '09e42ffb-cdf8-4a21-99e2-b3aea11f68f2' OR (EntityID = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND Name = 'ID')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '09e42ffb-cdf8-4a21-99e2-b3aea11f68f2',
            '44F5D40A-3A35-4CFC-8CC1-697122641878', -- Entity: Betty Client: Conversation Threads
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
            'ID',
            'ID',
            NULL,
            'uniqueidentifier',
            16,
            0,
            0,
            0,
            'newsequentialid()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            1,
            1,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'D2ABB625-971A-4976-9AEA-511BA197B10F' OR (EntityID = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND Name = 'UserID')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'D2ABB625-971A-4976-9AEA-511BA197B10F',
            '44F5D40A-3A35-4CFC-8CC1-697122641878', -- Entity: Betty Client: Conversation Threads
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
            'UserID',
            'User ID',
            'Owner MJ: Users ID for this conversation thread mapping; enforces strict per-user isolation.',
            'uniqueidentifier',
            16,
            0,
            0,
            0,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '74b212a2-466d-4be7-88e8-373de5569efe' OR (EntityID = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND Name = 'MJConversationID')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '74b212a2-466d-4be7-88e8-373de5569efe',
            '44F5D40A-3A35-4CFC-8CC1-697122641878', -- Entity: Betty Client: Conversation Threads
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
            'MJConversationID',
            'MJ Conversation ID',
            'Primary key of the local MJ: Conversations record.',
            'uniqueidentifier',
            16,
            0,
            0,
            0,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '4a26459b-bb6d-41cd-a521-ff9d1c51973f' OR (EntityID = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND Name = 'BranchKey')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '4a26459b-bb6d-41cd-a521-ff9d1c51973f',
            '44F5D40A-3A35-4CFC-8CC1-697122641878', -- Entity: Betty Client: Conversation Threads
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
            'BranchKey',
            'Branch Key',
            'Deterministic hash of the live, on-branch ancestor message lineage in MJ Explorer.',
            'nvarchar',
            256,
            0,
            0,
            0,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '641c715c-2216-4635-9901-8df21fec6d45' OR (EntityID = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND Name = 'BettyConversationID')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '641c715c-2216-4635-9901-8df21fec6d45',
            '44F5D40A-3A35-4CFC-8CC1-697122641878', -- Entity: Betty Client: Conversation Threads
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
            'BettyConversationID',
            'Betty Conversation ID',
            'Remote Betty Cloud conversationId returned by POST /betty/v1/messages for this branch.',
            'nvarchar',
            256,
            0,
            0,
            0,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'f2c8730e-556d-41ca-9691-272f7c49f1b6' OR (EntityID = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND Name = '__mj_CreatedAt')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'f2c8730e-556d-41ca-9691-272f7c49f1b6',
            '44F5D40A-3A35-4CFC-8CC1-697122641878', -- Entity: Betty Client: Conversation Threads
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
            '__mj_CreatedAt',
            'Created At',
            NULL,
            'datetimeoffset',
            10,
            34,
            7,
            0,
            'getutcdate()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'b3d9fc61-15c4-4832-9e60-c2279afd13b6' OR (EntityID = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND Name = '__mj_UpdatedAt')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'b3d9fc61-15c4-4832-9e60-c2279afd13b6',
            '44F5D40A-3A35-4CFC-8CC1-697122641878', -- Entity: Betty Client: Conversation Threads
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'),
            '__mj_UpdatedAt',
            'Updated At',
            NULL,
            'datetimeoffset',
            10,
            34,
            7,
            0,
            'getutcdate()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'b34b7296-b07d-48da-aad6-6d534e23da11' OR (EntityID = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND Name = 'ID')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'b34b7296-b07d-48da-aad6-6d534e23da11',
            'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', -- Entity: Betty Client: Settings
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
            'ID',
            'ID',
            NULL,
            'uniqueidentifier',
            16,
            0,
            0,
            0,
            'newsequentialid()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            1,
            1,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'fbafd60d-56d8-4dfd-8140-512164b99d40' OR (EntityID = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND Name = 'Key')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'fbafd60d-56d8-4dfd-8140-512164b99d40',
            'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', -- Entity: Betty Client: Settings
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
            'Key',
            'Key',
            'Unique setting key (e.g. allowLocalDataReads, dataSharingLevel, allowedDelegatedAgents).',
            'nvarchar',
            200,
            0,
            0,
            0,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            1,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '63ae9df2-ab42-464e-bd59-2b980c8bb0f1' OR (EntityID = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND Name = 'Value')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '63ae9df2-ab42-464e-bd59-2b980c8bb0f1',
            'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', -- Entity: Betty Client: Settings
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
            'Value',
            'Value',
            'Serialized setting value (boolean string, enum string, or JSON array).',
            'nvarchar',
            -1,
            0,
            0,
            1,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'ec6d72a3-7962-4791-9c67-99a9547e7116' OR (EntityID = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND Name = 'Description')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'ec6d72a3-7962-4791-9c67-99a9547e7116',
            'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', -- Entity: Betty Client: Settings
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
            'Description',
            'Description',
            'Human-readable explanation of what this policy setting controls.',
            'nvarchar',
            1000,
            0,
            0,
            1,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '47b55eb1-e07e-46f1-9cdd-2eb8a10f4de7' OR (EntityID = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND Name = '__mj_CreatedAt')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '47b55eb1-e07e-46f1-9cdd-2eb8a10f4de7',
            'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', -- Entity: Betty Client: Settings
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
            '__mj_CreatedAt',
            'Created At',
            NULL,
            'datetimeoffset',
            10,
            34,
            7,
            0,
            'getutcdate()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            1,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '0e1f7c1f-9c5a-4867-bc52-cf762f5d6654' OR (EntityID = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND Name = '__mj_UpdatedAt')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '0e1f7c1f-9c5a-4867-bc52-cf762f5d6654',
            'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', -- Entity: Betty Client: Settings
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'),
            '__mj_UpdatedAt',
            'Updated At',
            NULL,
            'datetimeoffset',
            10,
            34,
            7,
            0,
            'getutcdate()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;


/* SQL text to sync betty_client entity unique keys and indexes */

INSERT INTO [${mjSchema}].[EntityUniqueKey] ([ID], [EntityID], [Name], [FieldNames], [FilterDefinition]) VALUES ('1468b95b-e3ef-4bbd-a0e3-429ecd2810c5', '44F5D40A-3A35-4CFC-8CC1-697122641878', 'UQ_betty_client_ConversationThread_Branch', 'UserID,MJConversationID,BranchKey', NULL);
INSERT INTO [${mjSchema}].[EntityUniqueKey] ([ID], [EntityID], [Name], [FieldNames], [FilterDefinition]) VALUES ('0f4b52f5-3460-42eb-b13a-fcbc382204b8', 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', 'UQ_betty_client_Setting_Key', 'Key', NULL);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'd905b7e5-1bac-4348-ad6d-4cb1e8618c96', '44F5D40A-3A35-4CFC-8CC1-697122641878', 'PK_betty_client_ConversationThread', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND existing.[Name] = 'PK_betty_client_ConversationThread');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'd8f35d86-a673-4b74-b61c-d6d8f30884c8', ei.[ID], '09E42FFB-CDF8-4A21-99E2-B3AEA11F68F2', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND ei.[Name] = 'PK_betty_client_ConversationThread' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '4ef7c28e-91ea-4ae6-8194-9153babc0138', '44F5D40A-3A35-4CFC-8CC1-697122641878', 'UQ_betty_client_ConversationThread_Branch', 'BTree', 'NONCLUSTERED', 1, 0, 0, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND existing.[Name] = 'UQ_betty_client_ConversationThread_Branch');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '8312D35A-BE04-46F0-83B5-29E73D5E802E', ei.[ID], 'D2ABB625-971A-4976-9AEA-511BA197B10F', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND ei.[Name] = 'UQ_betty_client_ConversationThread_Branch' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'd751c2c9-77e2-4cfb-86ea-9a4ffddd2b5c', ei.[ID], '74B212A2-466D-4BE7-88E8-373DE5569EFE', NULL, 2, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND ei.[Name] = 'UQ_betty_client_ConversationThread_Branch' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 2);
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '56302c87-ad92-48c6-b955-9938f8fd0a2c', ei.[ID], '4A26459B-BB6D-41CD-A521-FF9D1C51973F', NULL, 3, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878' AND ei.[Name] = 'UQ_betty_client_ConversationThread_Branch' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 3);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '5088e0a6-110c-4d8a-9170-d9cf7b62cfa6', 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', 'PK_betty_client_Setting', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND existing.[Name] = 'PK_betty_client_Setting');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '0ebdaa0e-8825-44d2-9d6b-b3315f6d7629', ei.[ID], 'B34B7296-B07D-48DA-AAD6-6D534E23DA11', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND ei.[Name] = 'PK_betty_client_Setting' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '41b7b52e-5aaf-4366-8b17-f92c2c94f4aa', 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC', 'UQ_betty_client_Setting_Key', 'BTree', 'NONCLUSTERED', 1, 0, 0, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND existing.[Name] = 'UQ_betty_client_Setting_Key');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '1bdc7763-1d26-49bd-80da-cffc3396047a', ei.[ID], 'FBAFD60D-56D8-4DFD-8140-512164B99D40', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AND ei.[Name] = 'UQ_betty_client_Setting_Key' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);

/* Base View SQL for Betty Client: Conversation Threads */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Conversation Threads
-- Item: vwConversationThreads
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Betty Client: Conversation Threads
-----               SCHEMA:      betty_client
-----               BASE TABLE:  ConversationThread
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwConversationThreads]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwConversationThreads];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwConversationThreads]
AS
SELECT
    c.*
FROM
    [${flyway:defaultSchema}].[ConversationThread] AS c
GO
GRANT SELECT ON [${flyway:defaultSchema}].[vwConversationThreads] TO [cdp_Developer], [cdp_Integration];

/* Base View Permissions SQL for Betty Client: Conversation Threads */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Conversation Threads
-- Item: Permissions for vwConversationThreads
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

GRANT SELECT ON [${flyway:defaultSchema}].[vwConversationThreads] TO [cdp_Developer], [cdp_Integration];

/* spCreate SQL for Betty Client: Conversation Threads */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Conversation Threads
-- Item: spCreateConversationThread
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR ConversationThread
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateConversationThread]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateConversationThread];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateConversationThread]
    @ID uniqueidentifier = NULL,
    @UserID uniqueidentifier,
    @MJConversationID uniqueidentifier,
    @BranchKey nvarchar(128),
    @BettyConversationID nvarchar(128)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[ConversationThread]
            (
                [ID],
                [UserID],
                [MJConversationID],
                [BranchKey],
                [BettyConversationID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @UserID,
                @MJConversationID,
                @BranchKey,
                @BettyConversationID
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[ConversationThread]
            (
                [UserID],
                [MJConversationID],
                [BranchKey],
                [BettyConversationID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @UserID,
                @MJConversationID,
                @BranchKey,
                @BettyConversationID
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwConversationThreads] WHERE [ID] = @__mj_InsertedID
END
GO
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateConversationThread] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Betty Client: Conversation Threads */

GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateConversationThread] TO [cdp_Developer], [cdp_Integration];

/* spUpdate SQL for Betty Client: Conversation Threads */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Conversation Threads
-- Item: spUpdateConversationThread
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR ConversationThread
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateConversationThread]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateConversationThread];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateConversationThread]
    @ID uniqueidentifier,
    @UserID uniqueidentifier = NULL,
    @MJConversationID uniqueidentifier = NULL,
    @BranchKey nvarchar(128) = NULL,
    @BettyConversationID nvarchar(128) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[ConversationThread]
    SET
        [UserID] = ISNULL(@UserID, [UserID]),
        [MJConversationID] = ISNULL(@MJConversationID, [MJConversationID]),
        [BranchKey] = ISNULL(@BranchKey, [BranchKey]),
        [BettyConversationID] = ISNULL(@BettyConversationID, [BettyConversationID]),
        [__mj_UpdatedAt] = GETUTCDATE()
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwConversationThreads] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwConversationThreads]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateConversationThread] TO [cdp_Developer], [cdp_Integration]
GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the ConversationThread table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateConversationThread]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateConversationThread];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateConversationThread
ON [${flyway:defaultSchema}].[ConversationThread]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT UPDATE([__mj_UpdatedAt])
    BEGIN
        UPDATE
            [${flyway:defaultSchema}].[ConversationThread]
        SET
            __mj_UpdatedAt = GETUTCDATE()
        FROM
            [${flyway:defaultSchema}].[ConversationThread] AS _organicTable
        INNER JOIN
            INSERTED AS I ON
            _organicTable.[ID] = I.[ID];
    END
END;
GO

/* spUpdate Permissions for Betty Client: Conversation Threads */

GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateConversationThread] TO [cdp_Developer], [cdp_Integration];

/* spDelete SQL for Betty Client: Conversation Threads */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Conversation Threads
-- Item: spDeleteConversationThread
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR ConversationThread
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteConversationThread]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteConversationThread];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteConversationThread]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[ConversationThread]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteConversationThread] TO [cdp_Developer], [cdp_Integration];

/* spDelete Permissions for Betty Client: Conversation Threads */

GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteConversationThread] TO [cdp_Developer], [cdp_Integration];


/* Base View SQL for Betty Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Settings
-- Item: vwSettings
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Betty Client: Settings
-----               SCHEMA:      betty_client
-----               BASE TABLE:  Setting
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwSettings]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwSettings];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwSettings]
AS
SELECT
    s.*
FROM
    [${flyway:defaultSchema}].[Setting] AS s
GO
GRANT SELECT ON [${flyway:defaultSchema}].[vwSettings] TO [cdp_UI], [cdp_Developer], [cdp_Integration];

/* Base View Permissions SQL for Betty Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Settings
-- Item: Permissions for vwSettings
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

GRANT SELECT ON [${flyway:defaultSchema}].[vwSettings] TO [cdp_UI], [cdp_Developer], [cdp_Integration];

/* spCreate SQL for Betty Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Settings
-- Item: spCreateSetting
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Setting
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateSetting]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateSetting];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateSetting]
    @ID uniqueidentifier = NULL,
    @Key nvarchar(100),
    @Value_Clear bit = 0,
    @Value nvarchar(MAX) = NULL,
    @Description_Clear bit = 0,
    @Description nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Setting]
            (
                [ID],
                [Key],
                [Value],
                [Description]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @Key,
                CASE WHEN @Value_Clear = 1 THEN NULL ELSE ISNULL(@Value, NULL) END,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Setting]
            (
                [Key],
                [Value],
                [Description]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @Key,
                CASE WHEN @Value_Clear = 1 THEN NULL ELSE ISNULL(@Value, NULL) END,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwSettings] WHERE [ID] = @__mj_InsertedID
END
GO
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateSetting] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Betty Client: Settings */

GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateSetting] TO [cdp_Developer], [cdp_Integration];

/* spUpdate SQL for Betty Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Settings
-- Item: spUpdateSetting
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR Setting
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateSetting]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateSetting];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateSetting]
    @ID uniqueidentifier,
    @Key nvarchar(100) = NULL,
    @Value_Clear bit = 0,
    @Value nvarchar(MAX) = NULL,
    @Description_Clear bit = 0,
    @Description nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[Setting]
    SET
        [Key] = ISNULL(@Key, [Key]),
        [Value] = CASE WHEN @Value_Clear = 1 THEN NULL ELSE ISNULL(@Value, [Value]) END,
        [Description] = CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, [Description]) END,
        [__mj_UpdatedAt] = GETUTCDATE()
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwSettings] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwSettings]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateSetting] TO [cdp_Developer], [cdp_Integration]
GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Setting table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateSetting]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateSetting];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateSetting
ON [${flyway:defaultSchema}].[Setting]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT UPDATE([__mj_UpdatedAt])
    BEGIN
        UPDATE
            [${flyway:defaultSchema}].[Setting]
        SET
            __mj_UpdatedAt = GETUTCDATE()
        FROM
            [${flyway:defaultSchema}].[Setting] AS _organicTable
        INNER JOIN
            INSERTED AS I ON
            _organicTable.[ID] = I.[ID];
    END
END;
GO

/* spUpdate Permissions for Betty Client: Settings */

GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateSetting] TO [cdp_Developer], [cdp_Integration];

/* spDelete SQL for Betty Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Betty Client: Settings
-- Item: spDeleteSetting
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR Setting
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteSetting]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteSetting];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteSetting]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[Setting]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteSetting] TO [cdp_Developer], [cdp_Integration];

/* spDelete Permissions for Betty Client: Settings */

GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteSetting] TO [cdp_Developer], [cdp_Integration];
