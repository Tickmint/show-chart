const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4';

export interface PagesContext {
  request: Request;
  params: {
    path?: string | string[];
  };
  env?: Record<string, string | undefined>;
}

export interface RateLimitRecord {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

const ipStore = new Map<string, RateLimitRecord>();

export function resetRateLimitStore(): void {
  ipStore.clear();
}

export function getClientIp(request: Request): string {
  const cfConnectingIp = request.headers.get('cf-connecting-ip');
  if (cfConnectingIp) {
    return cfConnectingIp.trim();
  }
  const xRealIp = request.headers.get('x-real-ip');
  if (xRealIp) {
    return xRealIp.trim();
  }
  const xForwardedFor = request.headers.get('x-forwarded-for');
  if (xForwardedFor) {
    const firstIp = xForwardedFor.split(',')[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  return 'unknown';
}

export function checkRateLimit(
  ip: string,
  maxRequests: number = 20,
  windowMs: number = 60_000,
  now: number = Date.now(),
): RateLimitResult {
  if (ipStore.size > 10_000) {
    for (const [key, record] of ipStore.entries()) {
      if (record.resetAt <= now) {
        ipStore.delete(key);
      }
    }
  }

  const current = ipStore.get(ip);
  if (!current || current.resetAt <= now) {
    const record: RateLimitRecord = {
      count: 1,
      resetAt: now + windowMs,
    };
    ipStore.set(ip, record);
    return {
      allowed: true,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - 1),
      resetAt: record.resetAt,
      retryAfterSeconds: 0,
    };
  }

  if (current.count >= maxRequests) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((current.resetAt - now) / 1000),
    );
    return {
      allowed: false,
      limit: maxRequests,
      remaining: 0,
      resetAt: current.resetAt,
      retryAfterSeconds,
    };
  }

  current.count += 1;
  return {
    allowed: true,
    limit: maxRequests,
    remaining: Math.max(0, maxRequests - current.count),
    resetAt: current.resetAt,
    retryAfterSeconds: 0,
  };
}

function buildCorsHeaders(): HeadersInit {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
    'Access-Control-Expose-Headers':
      'Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset',
  };
}

function normalizePathParam(pathParam: string | string[] | undefined): string {
  if (Array.isArray(pathParam)) {
    return pathParam.join('/');
  }
  return pathParam || '';
}

function resolveServerConfig(env?: Record<string, string | undefined>) {
  const accountId = (
    env?.CLOUDFLARE_ACCOUNT_ID ||
    env?.VITE_CLOUDFLARE_ACCOUNT_ID ||
    ''
  ).trim();
  const apiToken = (
    env?.CLOUDFLARE_API_TOKEN ||
    env?.VITE_CLOUDFLARE_API_TOKEN ||
    env?.VITE_CLOUDFLARE_R2_API_TOKEN ||
    env?.CLOUDFLARE_R2_API_TOKEN ||
    ''
  ).trim();
  const r2Bucket = (
    env?.CLOUDFLARE_R2_BUCKET_NAME ||
    env?.VITE_CLOUDFLARE_R2_BUCKET_NAME ||
    env?.CLOUDFLARE_R2_BUCKET ||
    env?.VITE_CLOUDFLARE_R2_BUCKET ||
    'tickmint-case-data'
  ).trim();
  const d1DatabaseId = (
    env?.CLOUDFLARE_D1_DATABASE_ID ||
    env?.VITE_CLOUDFLARE_D1_DATABASE_ID ||
    ''
  ).trim();
  return { accountId, apiToken, r2Bucket, d1DatabaseId };
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, params, env } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(),
    });
  }

  const clientIp = getClientIp(request);
  const maxRequests = Number(env?.RATE_LIMIT_MAX_REQUESTS) || 20;
  const windowSeconds = Number(env?.RATE_LIMIT_WINDOW_SECONDS) || 60;
  const rateLimit = checkRateLimit(clientIp, maxRequests, windowSeconds * 1000);

  if (!rateLimit.allowed) {
    return new Response(
      JSON.stringify({
        success: false,
        errors: [
          {
            message:
              'Rate limit exceeded. Too many requests, please try again later.',
          },
        ],
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(rateLimit.retryAfterSeconds),
          'X-RateLimit-Limit': String(rateLimit.limit),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(Math.ceil(rateLimit.resetAt / 1000)),
          ...buildCorsHeaders(),
        },
      },
    );
  }

  const pathSegments = normalizePathParam(params.path).replace(/^\/+/, '');
  const isServerD1Query = method === 'POST' && pathSegments === 'd1/query';
  const isServerR2Read =
    (method === 'GET' || method === 'HEAD') &&
    /^r2\/objects\/.+/.test(pathSegments);
  const isR2Read =
    isServerR2Read ||
    ((method === 'GET' || method === 'HEAD') &&
      /^accounts\/[^/]+\/r2\/buckets\/[^/]+\/objects\/.+/.test(pathSegments));
  const isD1Query =
    isServerD1Query ||
    (method === 'POST' &&
      /^accounts\/[^/]+\/d1\/database\/[^/]+\/query$/.test(pathSegments));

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
          'X-RateLimit-Limit': String(rateLimit.limit),
          'X-RateLimit-Remaining': String(rateLimit.remaining),
          'X-RateLimit-Reset': String(Math.ceil(rateLimit.resetAt / 1000)),
          ...buildCorsHeaders(),
        },
      },
    );
  }

  const serverConfig = resolveServerConfig(env);
  const incomingUrl = new URL(request.url);
  let upstreamPath = pathSegments;

  if (isServerD1Query) {
    if (
      !serverConfig.accountId ||
      !serverConfig.d1DatabaseId ||
      !serverConfig.apiToken
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          errors: [
            { message: 'Server Cloudflare D1 configuration is missing.' },
          ],
        }),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            ...buildCorsHeaders(),
          },
        },
      );
    }
    upstreamPath = `accounts/${serverConfig.accountId}/d1/database/${serverConfig.d1DatabaseId}/query`;
  } else if (isServerR2Read) {
    if (
      !serverConfig.accountId ||
      !serverConfig.r2Bucket ||
      !serverConfig.apiToken
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          errors: [
            { message: 'Server Cloudflare R2 configuration is missing.' },
          ],
        }),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            ...buildCorsHeaders(),
          },
        },
      );
    }
    const objectKey = pathSegments.slice('r2/objects/'.length);
    upstreamPath = `accounts/${serverConfig.accountId}/r2/buckets/${serverConfig.r2Bucket}/objects/${objectKey}`;
  }

  const targetUrl = `${CLOUDFLARE_API_BASE}/${upstreamPath}${incomingUrl.search}`;

  const forwardHeaders = new Headers();
  const authHeader =
    serverConfig.apiToken && (isServerD1Query || isServerR2Read)
      ? `Bearer ${serverConfig.apiToken}`
      : request.headers.get('Authorization') ||
        (serverConfig.apiToken ? `Bearer ${serverConfig.apiToken}` : null);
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
  responseHeaders.set('X-RateLimit-Limit', String(rateLimit.limit));
  responseHeaders.set('X-RateLimit-Remaining', String(rateLimit.remaining));
  responseHeaders.set(
    'X-RateLimit-Reset',
    String(Math.ceil(rateLimit.resetAt / 1000)),
  );

  const corsHeaders = buildCorsHeaders() as Record<string, string>;
  for (const [headerName, headerValue] of Object.entries(corsHeaders)) {
    responseHeaders.set(headerName, headerValue);
  }

  if (isR2Read && upstreamResponse.ok) {
    responseHeaders.set('Cache-Control', 'public, max-age=86400');
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}
