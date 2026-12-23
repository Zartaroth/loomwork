import { describe, expect, it } from 'vitest';
import {
  extractHeaderToken,
  extractQueryToken,
  generateAuthToken,
  isAllowedHostHeader,
  isValidToken,
} from '../index.ts';

describe('web server security helpers', () => {
  it('validates Host headers strictly for 127.0.0.1:<port> and localhost:<port>', () => {
    expect(isAllowedHostHeader('127.0.0.1:4321', 4321)).toBe(true);
    expect(isAllowedHostHeader('localhost:4321', 4321)).toBe(true);
    expect(isAllowedHostHeader('LOCALHOST:4321', 4321)).toBe(true);

    expect(isAllowedHostHeader(undefined, 4321)).toBe(false);
    expect(isAllowedHostHeader('127.0.0.1:9999', 4321)).toBe(false);
    expect(isAllowedHostHeader('evil.example:4321', 4321)).toBe(false);
    expect(isAllowedHostHeader('127.0.0.1.evil.com:4321', 4321)).toBe(false);
    expect(isAllowedHostHeader('[::1]:4321', 4321)).toBe(false);
  });

  it('generates and verifies tokens in constant time and extracts query/header tokens', () => {
    const token = generateAuthToken();
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(isValidToken(token, token)).toBe(true);
    expect(isValidToken(`${token}x`, token)).toBe(false);
    expect(isValidToken('', token)).toBe(false);
    expect(isValidToken(null, token)).toBe(false);

    const url = new URL(`http://127.0.0.1:4321/?token=${token}`);
    expect(extractQueryToken(url)).toBe(token);
    expect(extractQueryToken(new URL('http://127.0.0.1:4321/'))).toBeNull();

    expect(extractHeaderToken({ authorization: `Bearer ${token}` })).toBe(token);
    expect(extractHeaderToken({ 'x-loomwork-token': token })).toBe(token);
    expect(extractHeaderToken({})).toBeNull();
  });
});
