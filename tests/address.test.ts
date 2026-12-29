import { describe, expect, it } from 'vitest';
import { hideEmails, isEmptyPage, pageKey, shareableAddress, shareableTitle, siteName } from '../lib/address';

const same = (a: string, b: string) => pageKey(a) === pageKey(b);

describe('pageKey', () => {
  it('ignores tracking parts', () => {
    expect(same('https://a.example/x?utm_source=mail&fbclid=1', 'https://a.example/x')).toBe(true);
    expect(same('https://a.example/x?id=5&gclid=2', 'https://a.example/x?id=5')).toBe(true);
  });

  it.each([
    ['another search', 'https://a.example/?q=cats', 'https://a.example/?q=dogs'],
    ['another language', 'https://a.example/x?lang=fr', 'https://a.example/x?lang=en'],
    ['another part of a web app', 'https://mail.example/#inbox', 'https://mail.example/#sent'],
    ['another document', 'https://docs.example/d/1/edit', 'https://docs.example/d/2/edit'],
    ['http and https', 'http://a.example/', 'https://a.example/'],
    ['a parameter that only starts like a tracker', 'https://a.example/?utm=1', 'https://a.example/'],
  ])('keeps pages apart: %s', (_, a, b) => expect(same(a, b)).toBe(false));

  it('leaves encoding and odd addresses alone', () => {
    expect(pageKey('https://a.example/?q=a+b%20c&flag')).toBe('https://a.example/?q=a+b%20c&flag');
    expect(pageKey('not an address')).toBe('not an address');
    expect(pageKey('chrome://settings/?search=a')).toBe('chrome://settings/?search=a');
  });
});

it('recognises empty tabs', () => {
  for (const a of ['about:blank', 'chrome://newtab/', 'chrome://new-tab-page/'])
    expect(isEmptyPage(a)).toBe(true);
  for (const a of ['chrome://settings/', 'https://newtab.example/', '']) expect(isEmptyPage(a)).toBe(false);
});

it('names sites', () => {
  expect(siteName('https://www.example.com/a')).toBe('example.com');
  expect(siteName('http://localhost:3000/a')).toBe('localhost:3000');
  expect(siteName('file:///Users/me/secret.pdf')).toBe('Local file');
  expect(siteName('chrome://settings/')).toBe('chrome://settings');
  expect(siteName('')).toBe('');
});

describe('sharing', () => {
  it('drops everything private from addresses', () => {
    expect(shareableAddress('https://me:pw@a.example/x?token=s#code')).toBe('https://a.example/x');
    expect(shareableAddress('https://a.example/u/me@mail.example/x')).toBe('https://a.example/u/[email]/x');
    expect(shareableAddress('file:///Users/me/secret.pdf')).toBe('Local file');
    expect(shareableAddress('data:text/html,secret')).toBe('data:');
  });

  it('hides email addresses', () => {
    expect(hideEmails('Inbox (3) - first.last+x@mail.co.uk - Gmail')).toBe('Inbox (3) - [email] - Gmail');
    for (const email of ['me%40mail.example', 'first%2Btag%40mail.example', "o'brien@mail.example",
      'jose\u0301@mail.example', 'हिन्दी@mail.example', 'me@localhost'])
      expect(hideEmails(email)).toBe('[email]');
    expect(shareableAddress('https://a.example/me%2540mail.example/x')).toBe('https://a.example/[email]/x');
    expect(hideEmails('react@19.3.1')).toBe('react@19.3.1');
    expect(hideEmails('Meet @ 5pm, see @someone')).toBe('Meet @ 5pm, see @someone');
  });

  it.each([
    ['host.example/json?name=Jean SECRET', 'http://host.example/json?name=Jean%20SECRET'],
    ['a.example/?q=東&t=SECRET', 'https://www.a.example/?q=%E6%9D%B1&t=SECRET'],
    ['https://a.example/s?q=my SECRET', 'https://a.example/s?q=my+SECRET'],
    ['127.0.0.1:80/x?a=my SECRET', 'https://other.example/'],
    ['Redirecting to https://a.example/cb?code=SECRET', 'https://other.example/'],
    ['Go: a.example?code=SECRET now', 'https://other.example/'],
    ['localhost:3000/#SECRET', 'https://other.example/'],
  ])('removes private address parts from the title %s', (title, address) =>
    expect(shareableTitle(title, address)).not.toContain('SECRET'));

  it.each(['What is C#?', 'Should I use Node.js? A guide', 'Q&A #5: 1/2 price?', 'TCP/IP explained'])(
    'keeps the normal title %s', (title) => {
      expect(shareableTitle(title, 'https://a.example/')).toBe(title);
    });

  it('stays quick with very long text', () => {
    const start = performance.now();
    for (const text of ['a'.repeat(100_000), 'a.'.repeat(50_000), '%40'.repeat(30_000)]) {
      shareableAddress(`https://a.example/${text}`);
      shareableTitle(text, '');
    }
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
