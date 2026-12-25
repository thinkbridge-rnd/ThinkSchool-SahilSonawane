// Day 17: the quotes proxy.
//
// Browser -> SWA /api/* -> THIS Function (linked backend) -> quotes-api /api/*
//
// For every request it asks Entra for an access token with the Function's own
// SYSTEM-ASSIGNED MANAGED IDENTITY (no client secret, no key) and sends it to
// the Quotes API in X-Service-Authorization. The user's own token, if any,
// stays in Authorization, untouched, so login, can-edit-quotes and the
// quote-owner check in the API work exactly as before.
const { app } = require('@azure/functions');
const { ManagedIdentityCredential } = require('@azure/identity');

// App settings (identifiers, not secrets):
//   QUOTES_API_BASE_URL  https://quotes-api.<env>.centralindia.azurecontainerapps.io
//   QUOTES_API_SCOPE     api://fd8ed3bb-04ef-4b23-b1ba-2e908a67a329/.default
const API_BASE = (process.env.QUOTES_API_BASE_URL || '').replace(/\/+$/, '');
const API_SCOPE = process.env.QUOTES_API_SCOPE || '';

// No arguments = the system-assigned identity. The library caches the token
// and only asks Entra again shortly before it expires.
const credential = new ManagedIdentityCredential();

const REQUEST_HEADERS = ['authorization', 'content-type', 'accept'];
const RESPONSE_HEADERS = ['content-type', 'location', 'x-trace-id'];

// Claims only, never the token itself. Logged once per new token, so the
// Function's logs show which identity, issuer and audience were used.
let lastLoggedExpiry = 0;
function logTokenClaims(context, token) {
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  if (payload.exp === lastLoggedExpiry) return;
  lastLoggedExpiry = payload.exp;
  context.log(
    'Managed-identity token for the Quotes API: ' +
      JSON.stringify({
        iss: payload.iss,
        aud: payload.aud,
        ver: payload.ver,
        tid: payload.tid,
        oid: payload.oid,
        azp: payload.azp ?? payload.appid,
        roles: payload.roles,
        idtyp: payload.idtyp,
        exp: new Date(payload.exp * 1000).toISOString(),
      }),
  );
}

app.http('quotesProxy', {
  // Default route prefix is "api", so /api/quotes?page=1 arrives here with
  // path = "quotes" and is sent on to <API_BASE>/api/quotes?page=1.
  route: '{*path}',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  // Anonymous at the Functions level: once linked, SWA is the only caller the
  // Function's platform authentication lets through.
  authLevel: 'anonymous',
  handler: async (request, context) => {
    if (!API_BASE || !API_SCOPE) {
      context.error('QUOTES_API_BASE_URL or QUOTES_API_SCOPE is not set.');
      return { status: 500, jsonBody: { title: 'The quotes proxy is not configured.' } };
    }

    let token;
    try {
      ({ token } = await credential.getToken(API_SCOPE));
    } catch (error) {
      context.error(`Could not get a managed-identity token: ${error.message}`);
      return { status: 502, jsonBody: { title: 'Could not authenticate to the Quotes API.' } };
    }
    logTokenClaims(context, token);

    const headers = new Headers();
    for (const name of REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set('x-service-authorization', `Bearer ${token}`);

    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
    const target = `${API_BASE}/api/${request.params.path ?? ''}${new URL(request.url).search}`;

    let response;
    try {
      response = await fetch(target, {
        method: request.method,
        headers,
        body: body && body.byteLength > 0 ? body : undefined,
      });
    } catch (error) {
      context.error(`Quotes API unreachable: ${error.message}`);
      return { status: 502, jsonBody: { title: 'The Quotes API could not be reached.' } };
    }

    const responseHeaders = {};
    for (const name of RESPONSE_HEADERS) {
      const value = response.headers.get(name);
      if (value) responseHeaders[name] = value;
    }

    return {
      status: response.status,
      headers: responseHeaders,
      body: response.status === 204 ? undefined : Buffer.from(await response.arrayBuffer()),
    };
  },
});
