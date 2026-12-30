using System.Security.Claims;
using QuotesApi.Options;

namespace QuotesApi.Authentication;

public enum ServiceTokenDecision
{
    Allowed,
    MissingRole,
    WrongIdentity
}

// What a valid (signature, issuer, audience, lifetime already checked) service
// token must also carry. Takes a ClaimsPrincipal instead of HttpContext, so the
// rules can be unit tested without a web host.
//
// Claim names are the short JWT names ("roles", "oid") because the ServiceJwt
// scheme sets MapInboundClaims = false.
public static class ServiceTokenRules
{
    public static ServiceTokenDecision Check(ClaimsPrincipal principal, ServiceAuthOptions options)
    {
        var hasRole = principal.FindAll("roles")
            .Any(claim => string.Equals(claim.Value, options.RequiredRole, StringComparison.Ordinal));
        if (!hasRole)
            return ServiceTokenDecision.MissingRole;

        if (!string.IsNullOrWhiteSpace(options.AllowedObjectId)
            && !string.Equals(principal.FindFirst("oid")?.Value, options.AllowedObjectId, StringComparison.OrdinalIgnoreCase))
            return ServiceTokenDecision.WrongIdentity;

        return ServiceTokenDecision.Allowed;
    }
}
