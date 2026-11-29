import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { onRequest } from '../functions/api/cloudflare/[[path]].js';

describe('Cloudflare Pages Proxy Function (/api/cloudflare/*)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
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
});
