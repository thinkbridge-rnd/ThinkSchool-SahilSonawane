BEGIN TRANSACTION;
DROP INDEX [IX_Quotes_AuthorId] ON [Quotes];

CREATE INDEX [IX_Quotes_AuthorId_Covering] ON [Quotes] ([AuthorId]) INCLUDE ([Category], [Likes]);

INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
VALUES (N'20261215091749_AddAuthorCoveringIndex', N'10.0.15');

COMMIT;
GO

