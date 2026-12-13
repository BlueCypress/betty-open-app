-- ============================================================================
-- Betty Local Open App — Betty Admin application and Betty Administrator role
--
--   * Betty Administrator role — supplementary role (never auto-assigned at
--     install; org admins can assign it in MJ User Management). Grants CRUD on
--     betty_client.Setting and read access to betty_client.ConversationThread.
--   * Betty Admin application  — MJ Explorer app with a Settings nav tab
--     (`BettyAdminSettingsResource`), accessible to Betty Administrator and
--     Developer roles (DefaultForNewUser = 0). Sets SchemaAutoAddNewEntities to
--     `${flyway:defaultSchema}` so CodeGen routes betty_client entities here.
--
-- Literal GUIDs are used throughout so the Open App engine's
-- `extractApplicationIds` locates and retires the application cleanly on remove.
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('betty_client')
-- ============================================================================

-- 1. Betty Administrator role (supplementary; not auto-assigned)
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[Role] WHERE [ID] = 'D389CAEC-B317-4D81-9CA4-C0050EF70BE5')
BEGIN
    INSERT INTO [${mjSchema}].[Role] ([ID], [Name], [Description])
    VALUES (
        'D389CAEC-B317-4D81-9CA4-C0050EF70BE5',
        N'Betty Administrator',
        N'Supplementary role for administering Betty Local Open App data-sharing and delegated-agent policy settings in Betty Admin.'
    );
END
GO

-- 2. Betty Admin MJ Application
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[Application] WHERE [ID] = '1CDEB91B-407E-4F10-9A5E-3D62C0764865')
BEGIN
    INSERT INTO [${mjSchema}].[Application] (
        [ID],
        [Name],
        [Description],
        [Icon],
        [Color],
        [DefaultForNewUser],
        [DefaultSequence],
        [Status],
        [NavigationStyle],
        [HideNavBarIconWhenActive],
        [Path],
        [AutoUpdatePath],
        [SchemaAutoAddNewEntities],
        [DefaultNavItems]
    )
    VALUES (
        '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
        N'Betty Admin',
        N'Configure Betty Local data-sharing policy, delegated agent allowlist, and connection status.',
        N'fa-solid fa-book-open',
        N'#264FAF',
        0,
        92,
        N'Active',
        N'App Switcher',
        0,
        N'betty-admin',
        0,
        N'${flyway:defaultSchema}',
        N'[{"Label":"Settings","Icon":"fa-solid fa-gear","ResourceType":"Custom","DriverClass":"BettyAdminSettingsResource","Status":"Active","isDefault":true}]'
    );
END
GO

-- 3. ApplicationRole grants: Betty Administrator + Developer
IF NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[ApplicationRole]
    WHERE [ApplicationID] = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
      AND [RoleID] = 'D389CAEC-B317-4D81-9CA4-C0050EF70BE5'
)
BEGIN
    INSERT INTO [${mjSchema}].[ApplicationRole] ([ID], [ApplicationID], [RoleID], [CanAccess], [CanAdmin])
    VALUES (
        '21CC0A8C-5999-44F2-B7AD-283ED89FEBFF',
        '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
        'D389CAEC-B317-4D81-9CA4-C0050EF70BE5',
        1,
        1
    );
END
GO

IF EXISTS (SELECT 1 FROM [${mjSchema}].[Role] WHERE [ID] = 'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E')
AND NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[ApplicationRole]
    WHERE [ApplicationID] = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
      AND [RoleID] = 'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E'
)
BEGIN
    INSERT INTO [${mjSchema}].[ApplicationRole] ([ID], [ApplicationID], [RoleID], [CanAccess], [CanAdmin])
    VALUES (
        '45C1235D-1B53-4A09-B6FD-78468846B371',
        '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
        'DEAFCCEC-6A37-EF11-86D4-000D3A4E707E',
        1,
        1
    );
END
GO

-- 4. Link betty_client entities to Betty Admin application
IF NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[ApplicationEntity]
    WHERE [ApplicationID] = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
      AND [EntityID] = 'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC'
)
BEGIN
    INSERT INTO [${mjSchema}].[ApplicationEntity] ([ApplicationID], [EntityID], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt])
    VALUES (
        '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
        'EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC',
        (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[ApplicationEntity] WHERE [ApplicationID] = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'),
        GETUTCDATE(),
        GETUTCDATE()
    );
END
GO

IF NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[ApplicationEntity]
    WHERE [ApplicationID] = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'
      AND [EntityID] = '44F5D40A-3A35-4CFC-8CC1-697122641878'
)
BEGIN
    INSERT INTO [${mjSchema}].[ApplicationEntity] ([ApplicationID], [EntityID], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt])
    VALUES (
        '1CDEB91B-407E-4F10-9A5E-3D62C0764865',
        '44F5D40A-3A35-4CFC-8CC1-697122641878',
        (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[ApplicationEntity] WHERE [ApplicationID] = '1CDEB91B-407E-4F10-9A5E-3D62C0764865'),
        GETUTCDATE(),
        GETUTCDATE()
    );
END
GO

-- 5. EntityPermission grants for Betty Administrator
INSERT INTO [${mjSchema}].[EntityPermission]
    ([EntityID], [RoleID], [Type], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt])
SELECT CAST('EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AS uniqueidentifier), CAST('D389CAEC-B317-4D81-9CA4-C0050EF70BE5' AS uniqueidentifier), 'Allow', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE()
WHERE NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[EntityPermission]
    WHERE [EntityID] = CAST('EDFFD26B-677C-4CA3-BDFD-CABF874F6CDC' AS uniqueidentifier)
      AND [RoleID] = CAST('D389CAEC-B317-4D81-9CA4-C0050EF70BE5' AS uniqueidentifier)
      AND [Type] = 'Allow'
);
GO

INSERT INTO [${mjSchema}].[EntityPermission]
    ([EntityID], [RoleID], [Type], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt])
SELECT CAST('44F5D40A-3A35-4CFC-8CC1-697122641878' AS uniqueidentifier), CAST('D389CAEC-B317-4D81-9CA4-C0050EF70BE5' AS uniqueidentifier), 'Allow', 1, 0, 0, 0, GETUTCDATE(), GETUTCDATE()
WHERE NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[EntityPermission]
    WHERE [EntityID] = CAST('44F5D40A-3A35-4CFC-8CC1-697122641878' AS uniqueidentifier)
      AND [RoleID] = CAST('D389CAEC-B317-4D81-9CA4-C0050EF70BE5' AS uniqueidentifier)
      AND [Type] = 'Allow'
);
GO
