/**
 * TypeGraphQL CRUD and View Resolvers for the `betty_client` Open App schema.
 *
 * MemberJunction's Open App installer excludes `betty_client` from host CodeGen
 * (`AddExcludeSchema`), so `@bluecypress/betty-server` MUST ship and export these
 * resolvers via `RESOLVER_PATHS` for MJAPI's `ServerBootstrap` to mount
 * `CreatebettyclientSetting`, `UpdatebettyclientSetting`, `DeletebettyclientSetting`, etc.
 * into the live GraphQL schema (used by `BettyAdminSettingsResourceComponent` in MJ Explorer).
 *
 * Every `@Field` carries an explicit type thunk (`() => String`, `() => Date`, etc.) so
 * reflection works reliably across `tsc`, `esbuild`, and `oxc` runtimes.
 */
import {
    AppContext,
    Arg,
    Ctx,
    DeleteOptionsInput,
    Field,
    GetReadOnlyProvider,
    GetReadWriteProvider,
    InputType,
    Int,
    KeyValuePairInput,
    Mutation,
    ObjectType,
    PubSub,
    PubSubEngine,
    Query,
    Resolver,
    ResolverBase,
    RestoreContextInput,
    RunDynamicViewInput,
    RunViewByIDInput,
    RunViewByNameInput,
} from '@memberjunction/server';
import { CompositeKey, EntityPermissionType } from '@memberjunction/core';

// ============================================================================
// Entity: Betty Client: Settings (betty_client.Setting -> bettyclientSetting)
// ============================================================================

@ObjectType({
    description:
        'Key/value policy settings for the Betty Local Open App (e.g. allowLocalDataReads, dataSharingLevel, allowedDelegatedAgents).',
})
export class bettyclientSetting_ {
    @Field(() => String)
    ID!: string;

    @Field(() => String, { nullable: true })
    Key?: string;

    @Field(() => String, { nullable: true })
    Value?: string | null;

    @Field(() => String, { nullable: true })
    Description?: string | null;

    @Field(() => Date)
    _mj__CreatedAt!: Date;

    @Field(() => Date)
    _mj__UpdatedAt!: Date;

    @Field(() => [String], { nullable: true })
    ReadableFields___?: string[];
}

@InputType()
export class CreatebettyclientSettingInput {
    @Field(() => String, { nullable: true })
    ID?: string;

    @Field(() => String)
    Key!: string;

    @Field(() => String, { nullable: true })
    Value?: string | null;

    @Field(() => String, { nullable: true })
    Description?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

@InputType()
export class UpdatebettyclientSettingInput {
    @Field(() => String)
    ID!: string;

    @Field(() => String, { nullable: true })
    Key?: string;

    @Field(() => String, { nullable: true })
    Value?: string | null;

    @Field(() => String, { nullable: true })
    Description?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

@ObjectType()
export class RunbettyclientSettingViewResult {
    @Field(() => [bettyclientSetting_])
    Results!: bettyclientSetting_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field(() => String, { nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(bettyclientSetting_)
export class bettyclientSettingResolver extends ResolverBase {
    @Query(() => RunbettyclientSettingViewResult, { nullable: true })
    async RunbettyclientSettingViewByID(
        @Arg('input', () => RunViewByIDInput) input: RunViewByIDInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunbettyclientSettingViewResult, { nullable: true })
    async RunbettyclientSettingViewByName(
        @Arg('input', () => RunViewByNameInput) input: RunViewByNameInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunbettyclientSettingViewResult, { nullable: true })
    async RunbettyclientSettingDynamicView(
        @Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Betty Client: Settings';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => bettyclientSetting_, { nullable: true })
    async bettyclientSetting(
        @Arg('ID', () => String) ID: string,
        @Ctx() { userPayload, providers }: AppContext,
    ): Promise<bettyclientSetting_ | null> {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        this.CheckUserReadPermissions('Betty Client: Settings', userPayload, provider);
        const sSQL =
            `SELECT * FROM ${provider.QuoteSchemaAndView('betty_client', 'vwSettings')} ` +
            `WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` +
            this.getRowLevelSecurityWhereClause(
                provider,
                'Betty Client: Settings',
                userPayload,
                EntityPermissionType.Read,
                'AND',
            );
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames(
            'Betty Client: Settings',
            rows && rows.length > 0 ? rows[0] : null,
            this.GetUserFromPayload(userPayload),
            provider,
        );
        return result as bettyclientSetting_ | null;
    }

    @Mutation(() => bettyclientSetting_)
    async CreatebettyclientSetting(
        @Arg('input', () => CreatebettyclientSettingInput) input: CreatebettyclientSettingInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Betty Client: Settings', input, provider, userPayload, pubSub);
    }

    @Mutation(() => bettyclientSetting_)
    async UpdatebettyclientSetting(
        @Arg('input', () => UpdatebettyclientSettingInput) input: UpdatebettyclientSettingInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Betty Client: Settings', input, provider, userPayload, pubSub);
    }

    @Mutation(() => bettyclientSetting_)
    async DeletebettyclientSetting(
        @Arg('ID', () => String) ID: string,
        @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Betty Client: Settings', key, options, provider, userPayload, pubSub);
    }
}

// ============================================================================
// Entity: Betty Client: Conversation Threads (betty_client.ConversationThread)
// ============================================================================

@ObjectType({
    description:
        'Maps a user-scoped (UserID, MJConversationID, BranchKey) tuple to a Betty Cloud server-side conversationId so regenerated branches stay isolated.',
})
export class bettyclientConversationThread_ {
    @Field(() => String)
    ID!: string;

    @Field(() => String, { nullable: true })
    UserID?: string;

    @Field(() => String, { nullable: true })
    MJConversationID?: string;

    @Field(() => String, { nullable: true })
    BranchKey?: string;

    @Field(() => String, { nullable: true })
    BettyConversationID?: string;

    @Field(() => Date)
    _mj__CreatedAt!: Date;

    @Field(() => Date)
    _mj__UpdatedAt!: Date;

    @Field(() => [String], { nullable: true })
    ReadableFields___?: string[];
}

@InputType()
export class CreatebettyclientConversationThreadInput {
    @Field(() => String, { nullable: true })
    ID?: string;

    @Field(() => String)
    UserID!: string;

    @Field(() => String)
    MJConversationID!: string;

    @Field(() => String)
    BranchKey!: string;

    @Field(() => String)
    BettyConversationID!: string;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

@InputType()
export class UpdatebettyclientConversationThreadInput {
    @Field(() => String)
    ID!: string;

    @Field(() => String, { nullable: true })
    UserID?: string;

    @Field(() => String, { nullable: true })
    MJConversationID?: string;

    @Field(() => String, { nullable: true })
    BranchKey?: string;

    @Field(() => String, { nullable: true })
    BettyConversationID?: string;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

@ObjectType()
export class RunbettyclientConversationThreadViewResult {
    @Field(() => [bettyclientConversationThread_])
    Results!: bettyclientConversationThread_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field(() => String, { nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(bettyclientConversationThread_)
export class bettyclientConversationThreadResolver extends ResolverBase {
    @Query(() => RunbettyclientConversationThreadViewResult, { nullable: true })
    async RunbettyclientConversationThreadViewByID(
        @Arg('input', () => RunViewByIDInput) input: RunViewByIDInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunbettyclientConversationThreadViewResult, { nullable: true })
    async RunbettyclientConversationThreadViewByName(
        @Arg('input', () => RunViewByNameInput) input: RunViewByNameInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunbettyclientConversationThreadViewResult, { nullable: true })
    async RunbettyclientConversationThreadDynamicView(
        @Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Betty Client: Conversation Threads';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => bettyclientConversationThread_, { nullable: true })
    async bettyclientConversationThread(
        @Arg('ID', () => String) ID: string,
        @Ctx() { userPayload, providers }: AppContext,
    ): Promise<bettyclientConversationThread_ | null> {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        this.CheckUserReadPermissions('Betty Client: Conversation Threads', userPayload, provider);
        const sSQL =
            `SELECT * FROM ${provider.QuoteSchemaAndView('betty_client', 'vwConversationThreads')} ` +
            `WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` +
            this.getRowLevelSecurityWhereClause(
                provider,
                'Betty Client: Conversation Threads',
                userPayload,
                EntityPermissionType.Read,
                'AND',
            );
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames(
            'Betty Client: Conversation Threads',
            rows && rows.length > 0 ? rows[0] : null,
            this.GetUserFromPayload(userPayload),
            provider,
        );
        return result as bettyclientConversationThread_ | null;
    }

    @Mutation(() => bettyclientConversationThread_)
    async CreatebettyclientConversationThread(
        @Arg('input', () => CreatebettyclientConversationThreadInput) input: CreatebettyclientConversationThreadInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Betty Client: Conversation Threads', input, provider, userPayload, pubSub);
    }

    @Mutation(() => bettyclientConversationThread_)
    async UpdatebettyclientConversationThread(
        @Arg('input', () => UpdatebettyclientConversationThreadInput) input: UpdatebettyclientConversationThreadInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Betty Client: Conversation Threads', input, provider, userPayload, pubSub);
    }

    @Mutation(() => bettyclientConversationThread_)
    async DeletebettyclientConversationThread(
        @Arg('ID', () => String) ID: string,
        @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine,
    ) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Betty Client: Conversation Threads', key, options, provider, userPayload, pubSub);
    }
}
