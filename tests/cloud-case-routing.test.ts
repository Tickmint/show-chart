import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import pako from 'pako';
import {
  extractCaseIdFromPath,
  fetchRemoteCase,
  getCloudflareConfig,
} from '../src/utils/cloudCaseService.js';

describe('Cloud Case Routing and Remote Fetch Service', () => {
  describe('extractCaseIdFromPath', () => {
    it('should extract case ID from standard /cases/<id> path', () => {
      expect(extractCaseIdFromPath('/cases/EUR_USD_test')).toBe('EUR_USD_test');
      expect(extractCaseIdFromPath('/cases/EUR_USD_test/')).toBe(
        'EUR_USD_test',
      );
    });

    it('should extract case ID from singular /case/<id> path', () => {
      expect(extractCaseIdFromPath('/case/gold_trade_123')).toBe(
        'gold_trade_123',
      );
    });

    it('should extract nested group and case id paths', () => {
      expect(extractCaseIdFromPath('/cases/Forex_Majors/EUR_USD')).toBe(
        'Forex_Majors/EUR_USD',
      );
    });

    it('should decode URI components correctly', () => {
      expect(extractCaseIdFromPath('/cases/Forex%20Majors/GBP%20USD')).toBe(
        'Forex Majors/GBP USD',
      );
    });

    it('should return null when path is root or has no case identifier', () => {
      expect(extractCaseIdFromPath('/')).toBeNull();
      expect(extractCaseIdFromPath('')).toBeNull();
      expect(extractCaseIdFromPath('/cases')).toBeNull();
      expect(extractCaseIdFromPath('/cases/')).toBeNull();
      expect(extractCaseIdFromPath('/dashboard/settings')).toBeNull();
    });
  });

  describe('getCloudflareConfig', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('should read cloudflare config with API token and bucket name', () => {
      const config = getCloudflareConfig();
      expect(config).toBeDefined();
      expect(typeof config.accountId).toBe('string');
      expect(typeof config.apiToken).toBe('string');
      expect(typeof config.r2Bucket).toBe('string');
      expect(config.r2Bucket).toBe('tickmint-case-data');
    });

    it('should read VITE_CLOUDFLARE_API_TOKEN into apiToken', () => {
      vi.stubEnv('VITE_CLOUDFLARE_API_TOKEN', 'unified-cf-token');

      const config = getCloudflareConfig();
      expect(config.apiToken).toBe('unified-cf-token');
    });

    it('should prioritize VITE_CLOUDFLARE_API_TOKEN over legacy VITE_CLOUDFLARE_R2_API_TOKEN', () => {
      vi.stubEnv('VITE_CLOUDFLARE_API_TOKEN', 'primary-cf-token');
      vi.stubEnv('VITE_CLOUDFLARE_R2_API_TOKEN', 'legacy-r2-token');

      const config = getCloudflareConfig();
      expect(config.apiToken).toBe('primary-cf-token');
    });

    it('should fall back to legacy VITE_CLOUDFLARE_R2_API_TOKEN when VITE_CLOUDFLARE_API_TOKEN is empty', () => {
      vi.stubEnv('VITE_CLOUDFLARE_API_TOKEN', '');
      vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
      vi.stubEnv('VITE_CLOUDFLARE_R2_API_TOKEN', 'legacy-r2-token');

      const config = getCloudflareConfig();
      expect(config.apiToken).toBe('legacy-r2-token');
    });

    it('should not expose d1ApiToken and return empty apiToken when all token env vars are empty', () => {
      vi.stubEnv('VITE_CLOUDFLARE_API_TOKEN', '');
      vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
      vi.stubEnv('VITE_CLOUDFLARE_R2_API_TOKEN', '');
      vi.stubEnv('CLOUDFLARE_R2_API_TOKEN', '');

      const config = getCloudflareConfig();
      expect('d1ApiToken' in config).toBe(false);
      expect(config.apiToken).toBe('');
    });
  });

  describe('fetchRemoteCase', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.restoreAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('should throw an error if caseId is empty', async () => {
      await expect(fetchRemoteCase('   ')).rejects.toThrow(
        'Case ID cannot be empty',
      );
    });

    it('should fetch and parse uncompressed JSON case data successfully', async () => {
      const mockData = {
        symbol: 'GBP/USD',
        title: 'Breakout Scenario',
        group: 'Forex Majors',
        timeframes: {
          H1: {
            candles: [
              {
                time: 1700000000,
                open: 1.25,
                high: 1.26,
                low: 1.24,
                close: 1.255,
              },
            ],
            drawings: [],
          },
        },
      };

      const mockJson = JSON.stringify(mockData);
      const encoder = new TextEncoder();
      const buffer = encoder.encode(mockJson).buffer;

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        arrayBuffer: async () => buffer,
      } as unknown as Response);

      const result = await fetchRemoteCase('GBP_USD_test');

      expect(result.id).toBe('GBP_USD_test');
      expect(result.name).toBe('GBP/USD');
      expect(result.title).toBe('Breakout Scenario');
      expect(result.group).toBe('Forex Majors');
      expect(result.data.symbol).toBe('GBP/USD');
      expect(result.data.timeframes?.['H1']?.candles.length).toBe(1);
    });

    it('should fetch and decompress gzipped case data (.json.gz) successfully', async () => {
      const mockData = {
        symbol: 'EUR/USD',
        title: 'Asian Liquidity Sweep',
        group: 'Forex Majors',
        timeframes: {
          M15: {
            candles: [
              {
                time: 1700000000,
                open: 1.08,
                high: 1.085,
                low: 1.079,
                close: 1.082,
              },
            ],
            drawings: [],
          },
        },
      };

      const mockJson = JSON.stringify(mockData);
      const compressed = pako.gzip(mockJson);

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/gzip' }),
        arrayBuffer: async () => compressed.buffer,
      } as unknown as Response);

      const result = await fetchRemoteCase('EUR_USD_test');

      expect(result.id).toBe('EUR_USD_test');
      expect(result.name).toBe('EUR/USD');
      expect(result.title).toBe('Asian Liquidity Sweep');
      expect(result.data.timeframes?.['M15']?.candles.length).toBe(1);
    });

    it('should fetch from Cloudflare R2 proxy URL with Bearer token authorization header when credentials are provided', async () => {
      const mockData = {
        symbol: 'USD/JPY',
        timeframes: {
          H1: {
            candles: [
              {
                time: 1700000000,
                open: 150,
                high: 151,
                low: 149,
                close: 150.5,
              },
            ],
            drawings: [],
          },
        },
      };

      const mockJson = JSON.stringify(mockData);
      const encoder = new TextEncoder();
      const buffer = encoder.encode(mockJson).buffer;

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        arrayBuffer: async () => buffer,
      } as unknown as Response);

      globalThis.fetch = fetchMock;

      const result = await fetchRemoteCase('USD_JPY_case', {
        accountId: 'test-account-id',
        apiToken: 'test-api-token',
        r2Bucket: 'custom-bucket',
      });

      expect(result.id).toBe('USD_JPY_case');
      expect(result.name).toBe('USD/JPY');
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/cloudflare/accounts/test-account-id/r2/buckets/custom-bucket/objects/cases-data/USD_JPY_case.json.gz',
        {
          headers: {
            Authorization: 'Bearer test-api-token',
          },
        },
      );
    });

    it('should throw an error when case is not found on any candidate url (404)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      } as unknown as Response);

      await expect(fetchRemoteCase('non_existent_case')).rejects.toThrow(
        "Case 'non_existent_case' not found on server.",
      );
    });
  });
});
