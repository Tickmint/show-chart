import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  onRequest,
  resetRateLimitStore,
  getClientIp,
} from '../functions/api/cloudflare/[[path]].js';

describe('Cloudflare Pages Proxy Function (/api/cloudflare/*)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    resetRateLimitStore();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('should return 204 with CORS headers for OPTIONS requests', async () => {
    const req = new Request(
      'https://tickmint.pages.dev/api/cloudflare/accounts/acc/d1/database/db/query',
      { method: 'OPTIONS' },
    );

    const res = await onRequest({
      request: req,
      params: { path: ['accounts', 'acc', 'd1', 'database', 'db', 'query'] },
    });

    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('should proxy POST D1 query requests and strip set-cookie header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, result: [] }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': '__cf_bm=abc; Path=/',
        },
      }),
    );
    globalThis.fetch = fetchMock;

    const req = new Request(
      'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/d1/database/db-1/query',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sql: 'SELECT 1', params: [] }),
      },
    );

    const res = await onRequest({
      request: req,
      params: {
        path: ['accounts', 'acc-1', 'd1', 'database', 'db-1', 'query'],
      },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/accounts/acc-1/d1/database/db-1/query',
      expect.objectContaining({
        method: 'POST',
      }),
    );
  });

  it('should proxy GET R2 object read requests and strip set-cookie header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('gzip-bytes', {
        status: 200,
        headers: {
          'Content-Type': 'application/gzip',
          'Set-Cookie': '__cf_bm=xyz; Path=/',
        },
      }),
    );
    globalThis.fetch = fetchMock;

    const req = new Request(
      'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/cases-data/test.json.gz',
      {
        method: 'GET',
        headers: {
          Authorization: 'Bearer r2-token',
        },
      },
    );

    const res = await onRequest({
      request: req,
      params: {
        path: 'accounts/acc-1/r2/buckets/bkt/objects/cases-data/test.json.gz',
      },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/accounts/acc-1/r2/buckets/bkt/objects/cases-data/test.json.gz',
      expect.objectContaining({
        method: 'GET',
      }),
    );
  });

  it('should reject disallowed methods or paths with 403', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    const putR2Req = new Request(
      'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/cases-data/test.json.gz',
      { method: 'PUT' },
    );

    const putRes = await onRequest({
      request: putR2Req,
      params: {
        path: 'accounts/acc-1/r2/buckets/bkt/objects/cases-data/test.json.gz',
      },
    });
    expect(putRes.status).toBe(403);

    const tokensReq = new Request(
      'https://tickmint.pages.dev/api/cloudflare/user/tokens/verify',
      { method: 'GET' },
    );
    const tokensRes = await onRequest({
      request: tokensReq,
      params: { path: 'user/tokens/verify' },
    });
    expect(tokensRes.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('IP Rate Limiting for *.pages.dev', () => {
    it('should extract client IP accurately from headers', () => {
      const req1 = new Request(
        'https://tickmint.pages.dev/api/cloudflare/test',
        {
          headers: { 'cf-connecting-ip': '203.0.113.195' },
        },
      );
      expect(getClientIp(req1)).toBe('203.0.113.195');

      const req2 = new Request(
        'https://tickmint.pages.dev/api/cloudflare/test',
        {
          headers: { 'x-real-ip': '198.51.100.42' },
        },
      );
      expect(getClientIp(req2)).toBe('198.51.100.42');

      const req3 = new Request(
        'https://tickmint.pages.dev/api/cloudflare/test',
        {
          headers: { 'x-forwarded-for': '192.0.2.1, 10.0.0.1' },
        },
      );
      expect(getClientIp(req3)).toBe('192.0.2.1');

      const req4 = new Request(
        'https://tickmint.pages.dev/api/cloudflare/test',
      );
      expect(getClientIp(req4)).toBe('unknown');
    });

    it('should allow requests within limit and attach X-RateLimit headers', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('data', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/data.json.gz',
        {
          headers: { 'cf-connecting-ip': '1.2.3.4' },
        },
      );

      const res = await onRequest({
        request: req,
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
        env: { RATE_LIMIT_MAX_REQUESTS: '5', RATE_LIMIT_WINDOW_SECONDS: '60' },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('X-RateLimit-Limit')).toBe('5');
      expect(res.headers.get('X-RateLimit-Remaining')).toBe('4');
      expect(res.headers.get('X-RateLimit-Reset')).toBeDefined();
    });

    it('should block with HTTP 429 when IP exceeds limit', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('data', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const makeReq = () =>
        new Request(
          'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/data.json.gz',
          {
            headers: { 'cf-connecting-ip': '1.2.3.4' },
          },
        );

      const env = {
        RATE_LIMIT_MAX_REQUESTS: '2',
        RATE_LIMIT_WINDOW_SECONDS: '30',
      };

      const res1 = await onRequest({
        request: makeReq(),
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
        env,
      });
      expect(res1.status).toBe(200);

      const res2 = await onRequest({
        request: makeReq(),
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
        env,
      });
      expect(res2.status).toBe(200);

      const res3 = await onRequest({
        request: makeReq(),
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
        env,
      });
      expect(res3.status).toBe(429);
      expect(res3.headers.get('Retry-After')).toBeDefined();
      expect(res3.headers.get('X-RateLimit-Remaining')).toBe('0');
      const body = await res3.json();
      expect(body.success).toBe(false);
      expect(body.errors[0].message).toContain('Rate limit exceeded');
    });

    it('should isolate rate limits across different client IPs', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('data', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const env = {
        RATE_LIMIT_MAX_REQUESTS: '1',
        RATE_LIMIT_WINDOW_SECONDS: '60',
      };

      const ip1Req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/data.json.gz',
        { headers: { 'cf-connecting-ip': '10.0.0.1' } },
      );
      const ip2Req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/data.json.gz',
        { headers: { 'cf-connecting-ip': '10.0.0.2' } },
      );

      const res1 = await onRequest({
        request: ip1Req,
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
        env,
      });
      expect(res1.status).toBe(200);

      const res1Blocked = await onRequest({
        request: ip1Req,
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
        env,
      });
      expect(res1Blocked.status).toBe(429);

      const res2 = await onRequest({
        request: ip2Req,
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
        env,
      });
      expect(res2.status).toBe(200);
    });

    it('should not count OPTIONS preflight requests toward rate limit', async () => {
      const optionsReq = new Request(
        'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/data.json.gz',
        {
          method: 'OPTIONS',
          headers: { 'cf-connecting-ip': '5.5.5.5' },
        },
      );

      const env = {
        RATE_LIMIT_MAX_REQUESTS: '1',
        RATE_LIMIT_WINDOW_SECONDS: '60',
      };

      for (let i = 0; i < 5; i++) {
        const res = await onRequest({
          request: optionsReq,
          params: {
            path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz',
          },
          env,
        });
        expect(res.status).toBe(204);
      }
    });

    it('should default to 20 requests per 60 seconds when env variables are not provided', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('data', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/data.json.gz',
        {
          headers: { 'cf-connecting-ip': '9.9.9.9' },
        },
      );

      const res = await onRequest({
        request: req,
        params: { path: 'accounts/acc-1/r2/buckets/bkt/objects/data.json.gz' },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('X-RateLimit-Limit')).toBe('20');
      expect(res.headers.get('X-RateLimit-Remaining')).toBe('19');
    });
  });

  describe('R2 Proxy Cache-Control', () => {
    it('should attach Cache-Control on GET R2 reads but not on POST D1 queries', async () => {
      globalThis.fetch = vi.fn().mockImplementation(
        async () =>
          new Response('data', {
            status: 200,
            headers: { 'Content-Type': 'application/gzip' },
          }),
      );

      const r2Req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/r2/buckets/bkt/objects/cases-data/test.json.gz',
        { method: 'GET', headers: { 'cf-connecting-ip': '2.2.2.2' } },
      );
      const r2Res = await onRequest({
        request: r2Req,
        params: {
          path: 'accounts/acc-1/r2/buckets/bkt/objects/cases-data/test.json.gz',
        },
      });
      expect(r2Res.status).toBe(200);
      expect(r2Res.headers.get('Cache-Control')).toBe('public, max-age=86400');

      const d1Req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/accounts/acc-1/d1/database/db-1/query',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': '2.2.2.3',
          },
          body: JSON.stringify({ sql: 'SELECT 1', params: [] }),
        },
      );
      const d1Res = await onRequest({
        request: d1Req,
        params: {
          path: 'accounts/acc-1/d1/database/db-1/query',
        },
      });
      expect(d1Res.status).toBe(200);
      expect(d1Res.headers.get('Cache-Control')).toBeNull();
    });
  });

  describe('Server-Side Secret Injection (/api/cloudflare/d1/query & /api/cloudflare/r2/objects/*)', () => {
    it('proxies POST /api/cloudflare/d1/query using server env credentials without client Authorization', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true, result: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      globalThis.fetch = fetchMock;

      const req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/d1/query',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': '3.3.3.1',
          },
          body: JSON.stringify({ sql: 'SELECT 1', params: [] }),
        },
      );

      const res = await onRequest({
        request: req,
        params: { path: ['d1', 'query'] },
        env: {
          CLOUDFLARE_ACCOUNT_ID: 'srv-acc',
          CLOUDFLARE_API_TOKEN: 'srv-secret-token',
          CLOUDFLARE_D1_DATABASE_ID: 'srv-d1-id',
        },
      });

      expect(res.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [upstreamUrl, upstreamInit] = fetchMock.mock
        .calls[0] as unknown as [string, RequestInit];
      expect(upstreamUrl).toBe(
        'https://api.cloudflare.com/client/v4/accounts/srv-acc/d1/database/srv-d1-id/query',
      );
      const headers = new Headers(upstreamInit.headers);
      expect(headers.get('Authorization')).toBe('Bearer srv-secret-token');
    });

    it('proxies GET /api/cloudflare/r2/objects/* using server env credentials with Cache-Control', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response('gzip-bytes', {
          status: 200,
          headers: { 'Content-Type': 'application/gzip' },
        }),
      );
      globalThis.fetch = fetchMock;

      const req = new Request(
        'https://tickmint.pages.dev/api/cloudflare/r2/objects/cases-data/test.json.gz',
        {
          method: 'GET',
          headers: { 'cf-connecting-ip': '3.3.3.2' },
        },
      );

      const res = await onRequest({
        request: req,
        params: { path: 'r2/objects/cases-data/test.json.gz' },
        env: {
          CLOUDFLARE_ACCOUNT_ID: 'srv-acc',
          CLOUDFLARE_API_TOKEN: 'srv-secret-token',
          CLOUDFLARE_R2_BUCKET_NAME: 'srv-bucket',
        },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400');
      const [upstreamUrl, upstreamInit] = fetchMock.mock
        .calls[0] as unknown as [string, RequestInit];
      expect(upstreamUrl).toBe(
        'https://api.cloudflare.com/client/v4/accounts/srv-acc/r2/buckets/srv-bucket/objects/cases-data/test.json.gz',
      );
      const headers = new Headers(upstreamInit.headers);
      expect(headers.get('Authorization')).toBe('Bearer srv-secret-token');
    });

    it('returns 500 when server env credentials are missing for server-side D1 or R2 endpoints', async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;

      const d1Res = await onRequest({
        request: new Request(
          'https://tickmint.pages.dev/api/cloudflare/d1/query',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'cf-connecting-ip': '3.3.3.3',
            },
            body: JSON.stringify({ sql: 'SELECT 1', params: [] }),
          },
        ),
        params: { path: 'd1/query' },
        env: {},
      });
      expect(d1Res.status).toBe(500);

      const r2Res = await onRequest({
        request: new Request(
          'https://tickmint.pages.dev/api/cloudflare/r2/objects/cases-data/test.json.gz',
          {
            method: 'GET',
            headers: { 'cf-connecting-ip': '3.3.3.4' },
          },
        ),
        params: { path: 'r2/objects/cases-data/test.json.gz' },
        env: {},
      });
      expect(r2Res.status).toBe(500);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
