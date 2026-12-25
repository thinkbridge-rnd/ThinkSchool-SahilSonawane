using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;
using QuotesApi.Authentication;
using QuotesApi.Options;

namespace QuotesApi.Middleware;

// Day 17: every /api request must come through the quotes proxy, which proves
// who it is with a managed-identity token in X-Service-Authorization.
//
//   no or invalid service token          -> 401
//   valid token, but no Quotes.Proxy role -> 403
//   valid token from another identity     -> 403
//   otherwise                             -> the request continues, and the
//                                            user's own token (Authorization)
//                                            is checked by the endpoints as before
//
// /health and /health/live are not under /api, so the platform probes still work.
public sealed class ServiceTokenMiddleware(
    RequestDelegate next,
    IOptions<ServiceAuthOptions> options,
    ILogger<ServiceTokenMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        var settings = options.Value;
        if (!settings.Enabled || !context.Request.Path.StartsWithSegments("/api"))
        {
            await next(context);
            return;
        }

        // AuthenticateAsync only returns the result. It does not replace
        // HttpContext.User, so the endpoints, the can-edit-quotes policy and the
        // quote-owner check still see the USER from the Authorization header.
        var result = await context.AuthenticateAsync(AuthSchemeSelector.ServiceJwtScheme);
        if (!result.Succeeded || result.Principal is null)
        {
            logger.LogWarning(
                "Service token missing or invalid for {Method} {Path}: {Reason}",
                context.Request.Method,
                context.Request.Path,
                result.Failure?.Message ?? "no X-Service-Authorization header");

            await Results.Problem(
                statusCode: StatusCodes.Status401Unauthorized,
                title: "Service token required",
                detail: "Call this API through the quotes proxy.").ExecuteAsync(context);
            return;
        }

        var principal = result.Principal;
        var decision = ServiceTokenRules.Check(principal, settings);
        if (decision != ServiceTokenDecision.Allowed)
        {
            logger.LogWarning(
                "Service token rejected ({Decision}) for {Method} {Path}: oid {ObjectId}, roles {Roles}",
                decision,
                context.Request.Method,
                context.Request.Path,
                principal.FindFirst("oid")?.Value,
                string.Join(",", principal.FindAll("roles").Select(c => c.Value)));

            await Results.Problem(
                statusCode: StatusCodes.Status403Forbidden,
                title: "Caller is not the quotes proxy").ExecuteAsync(context);
            return;
        }

        // Claims only, never the token: this line is the proof in the logs that
        // the call carried a managed-identity token, and from which identity.
        logger.LogInformation(
            "Service token accepted: iss {Issuer}, aud {Audience}, ver {Version}, oid {ObjectId}, azp {AuthorizedParty}, roles {Roles}",
            principal.FindFirst("iss")?.Value,
            principal.FindFirst("aud")?.Value,
            principal.FindFirst("ver")?.Value,
            principal.FindFirst("oid")?.Value,
            principal.FindFirst("azp")?.Value,
            string.Join(",", principal.FindAll("roles").Select(c => c.Value)));

        await next(context);
    }
}
