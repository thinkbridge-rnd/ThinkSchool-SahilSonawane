using System.Security.Claims;
using QuotesApi.Authentication;
using QuotesApi.Options;

namespace Quotes.Tests.Unit.Authentication;

public class ServiceTokenRulesTests
{
    private const string ProxyObjectId = "8268381b-70bf-40ab-936a-4488e34e7703";

    private static readonly ServiceAuthOptions Options = new()
    {
        Enabled = true,
        RequiredRole = "Quotes.Proxy",
        AllowedObjectId = ProxyObjectId
    };

    private static ClaimsPrincipal Principal(params (string Type, string Value)[] claims) =>
        new(new ClaimsIdentity(claims.Select(c => new Claim(c.Type, c.Value)), "ServiceJwt"));

    [Fact]
    public void Proxy_identity_with_the_role_is_allowed()
    {
        var principal = Principal(("roles", "Quotes.Proxy"), ("oid", ProxyObjectId));

        ServiceTokenRules.Check(principal, Options).Should().Be(ServiceTokenDecision.Allowed);
    }

    [Fact]
    public void Role_is_found_among_several_roles()
    {
        var principal = Principal(("roles", "Other.Role"), ("roles", "Quotes.Proxy"), ("oid", ProxyObjectId));

        ServiceTokenRules.Check(principal, Options).Should().Be(ServiceTokenDecision.Allowed);
    }

    [Fact]
    public void Token_without_the_role_is_rejected()
    {
        // e.g. a user's own Entra token for the same API: valid, but no app role.
        var principal = Principal(("scp", "quotes.write"), ("oid", ProxyObjectId));

        ServiceTokenRules.Check(principal, Options).Should().Be(ServiceTokenDecision.MissingRole);
    }

    [Fact]
    public void Role_name_is_case_sensitive()
    {
        var principal = Principal(("roles", "quotes.proxy"), ("oid", ProxyObjectId));

        ServiceTokenRules.Check(principal, Options).Should().Be(ServiceTokenDecision.MissingRole);
    }

    [Fact]
    public void Another_identity_with_the_role_is_rejected()
    {
        var principal = Principal(("roles", "Quotes.Proxy"), ("oid", "00000000-0000-0000-0000-000000000001"));

        ServiceTokenRules.Check(principal, Options).Should().Be(ServiceTokenDecision.WrongIdentity);
    }

    [Fact]
    public void Any_identity_with_the_role_is_allowed_when_no_object_id_is_configured()
    {
        var principal = Principal(("roles", "Quotes.Proxy"), ("oid", "00000000-0000-0000-0000-000000000001"));

        ServiceTokenRules.Check(principal, Options with { AllowedObjectId = "" })
            .Should().Be(ServiceTokenDecision.Allowed);
    }
}
