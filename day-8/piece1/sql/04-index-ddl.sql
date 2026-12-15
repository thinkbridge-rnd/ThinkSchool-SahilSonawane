BEGIN TRANSACTION;
CREATE UNIQUE CLUSTERED INDEX [CIX_Quotes_CreatedAt_Id] ON [Quotes] ([CreatedAt], [Id]);

INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
VALUES (N'20261215062505_AddClusteredCreatedAt', N'10.0.15');

COMMIT;
GO

BEGIN TRANSACTION;
CREATE INDEX [IX_Quotes_AuthorId] ON [Quotes] ([AuthorId]);

INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
VALUES (N'20261215063217_AddAuthorIndex', N'10.0.15');

COMMIT;
GO

BEGIN TRANSACTION;
CREATE INDEX [IX_Quotes_Category_CreatedAt] ON [Quotes] ([Category], [CreatedAt]) INCLUDE ([Likes]);

INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
VALUES (N'20261215064545_AddCategoryCoveringIndex', N'10.0.15');

COMMIT;
GO

