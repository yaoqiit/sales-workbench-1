import { vi } from 'vitest';

export const TEST_ACCOUNT = {
  id: 1,
  username: 'tester',
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
};

export const TEST_EXPIRES_AT = '2026-12-25T02:00:00.000Z';

export interface MockResponseSpec {
  body: unknown;
  status?: number;
}

export interface MockRequest {
  url: string;
  method: string;
  body: unknown;
}

type MockHandler = (request: MockRequest) => MockResponseSpec | Promise<MockResponseSpec>;

export function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

export function parseRequestBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') {
    return undefined;
  }
  try {
    return JSON.parse(init.body);
  } catch {
    return undefined;
  }
}

export function mockFetch(handler: MockHandler) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : String((input as { url?: unknown }).url ?? input);
    const result = await handler({
      url,
      method: init?.method ?? 'GET',
      body: parseRequestBody(init),
    });
    return jsonResponse(result.body, result.status ?? 200);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function authSuccess(account: typeof TEST_ACCOUNT = TEST_ACCOUNT): MockResponseSpec {
  return {
    body: { ok: true, data: { account, expiresAt: TEST_EXPIRES_AT } },
  };
}

export function authFailure(code: string, message: string, status = 401): MockResponseSpec {
  return {
    status,
    body: { ok: false, error: { code, message } },
  };
}
