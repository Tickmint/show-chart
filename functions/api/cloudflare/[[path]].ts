const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4';

export interface PagesContext {
  request: Request;
  params: {
    path?: string | string[];
  };
}

function buildCorsHeaders(): HeadersInit {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
  };
}

function normalizePathParam(pathParam: string | string[] | undefined): string {
  if (Array.isArray(pathParam)) {
    return pathParam.join('/');
  }
  return pathParam || '';
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, params } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(),
    });
  }

  const pathSegments = normalizePathParam(params.path).replace(/^\/+/, '');
  const isR2Read =
    (method === 'GET' || method === 'HEAD') &&
    /^accounts\/[^/]+\/r2\/buckets\/[^/]+\/objects\/.+/.test(pathSegments);
  const isD1Query =
    method === 'POST' &&
    /^accounts\/[^/]+\/d1\/database\/[^/]+\/query$/.test(pathSegments);

  if (!isR2Read && !isD1Query) {
    return new Response(
      JSON.stringify({
        success: false,
        errors: [{ message: 'Forbidden proxy endpoint' }],
      }),
      {
        status: 403,
        headers: {
          'Content-Type': 'application/json',
          ...buildCorsHeaders(),
        },
      },
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${CLOUDFLARE_API_BASE}/${pathSegments}${incomingUrl.search}`;

  const forwardHeaders = new Headers();
  const authHeader = request.headers.get('Authorization');
  if (authHeader) {
    forwardHeaders.set('Authorization', authHeader);
  }
  const contentTypeHeader = request.headers.get('Content-Type');
  if (contentTypeHeader) {
    forwardHeaders.set('Content-Type', contentTypeHeader);
  }
  const acceptHeader = request.headers.get('Accept');
  if (acceptHeader) {
    forwardHeaders.set('Accept', acceptHeader);
  }

  const upstreamResponse = await fetch(targetUrl, {
    method,
    headers: forwardHeaders,
    body: method === 'POST' ? request.body : undefined,
  });

  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.delete('set-cookie');

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}
