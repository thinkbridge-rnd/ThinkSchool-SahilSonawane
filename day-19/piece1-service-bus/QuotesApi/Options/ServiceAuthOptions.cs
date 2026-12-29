namespace QuotesApi.Options;

// Day 17: the quotes proxy (an Azure Function) calls this API with an Entra
// access token it gets from its own managed identity, sent in the
// X-Service-Authorization header. The user's own token stays in Authorization.
//
// Nothing here is secret: the role name and the proxy identity's object id
// appear in every token the proxy sends.
public sealed record ServiceAuthOptions
{
    public const string SectionName = "ServiceAuth";
    public const string HeaderName = "X-Service-Authorization";

    // Off by default, so local runs and the test suites keep working without
    // Entra. Switched on in Azure with the environment variable
    // ServiceAuth__Enabled=true on the quotes-api Container App.
    public bool Enabled { get; init; }

    // The app role (QuotesApi-Day3 app registration) the caller must hold.
    public string RequiredRole { get; init; } = "Quotes.Proxy";

    // The proxy's managed identity (its object id, the token's "oid" claim).
    // Empty = any identity that holds RequiredRole.
    public string AllowedObjectId { get; init; } = string.Empty;
}
