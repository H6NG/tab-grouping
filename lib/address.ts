/** Address parts that only track where a click came from. They never change the page. */
const TRACKING_PARAMS =
  /^(utm_.+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|yclid|igshid|mc_cid|mc_eid)$/i;

/**
 * Two tabs with the same key show the same page.
 *
 * When in doubt this treats pages as different. A missed duplicate costs
 * nothing, but a false one could later close a tab you wanted. That's why the
 * part after `#` is kept: many web apps use it to say which page you're on.
 */
export function pageKey(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return address;
  }
  if (!isWebPage(url)) return address;

  // Edit the text instead of using URLSearchParams, which would re-encode
  // the parts we want to leave exactly as they are.
  const kept = url.search
    .slice(1)
    .split('&')
    .filter((part) => part && !TRACKING_PARAMS.test(part.split('=')[0]!));

  const query = kept.length > 0 ? `?${kept.join('&')}` : '';
  return `${url.origin}${url.pathname}${query}${url.hash}`;
}

/** An empty tab: nothing would be lost by closing it. */
export function isEmptyPage(address: string): boolean {
  return /^(about:blank|chrome:\/\/(newtab|new-tab-page)\/?)$/i.test(address);
}

/** False for pages Chrome might not open again from their address alone, such as local files. */
export function canReopen(address: string): boolean {
  return /^(https?:\/\/|chrome:\/\/|about:blank$)/i.test(address);
}

/** Short label for a list, such as "github.com". */
export function siteName(address: string): string {
  try {
    const url = new URL(address);
    if (isWebPage(url)) return url.host.replace(/^www\./, '');
    if (url.protocol === 'file:') return 'Local file';
    if (url.host) return `${url.protocol}//${url.host}`;
    return url.protocol;
  } catch {
    return address ? 'Unknown address' : '';
  }
}

/**
 * Address that is safer to share: site and path only. Everything after `?` or
 * `#` is dropped, because that's where searches and sign-in codes end up.
 */
export function shareableAddress(address: string): string {
  try {
    const url = new URL(address);
    if (!isWebPage(url)) return siteName(address);
    const path = url.pathname.split('/').map((part) => {
      // An email can be hidden behind one or more layers of % codes.
      const readable = decode(part);
      const hidden = hideEmails(readable);
      return hidden === readable ? part : hidden;
    });
    return url.origin + path.join('/');
  } catch {
    return '';
  }
}

/** Title that is safer to share: no email addresses, no private address parts. */
export function shareableTitle(title: string, address: string): string {
  // A page without a title gets its address as the title, in a more readable form.
  if (comparable(title) === comparable(address)) return shareableAddress(address);
  return hideEmails(
    title
      // After a full address, drop the rest: a decoded search can contain spaces.
      .replace(/((?:[a-z][a-z0-9+.-]{1,20}:\/\/|(?<![\p{L}\p{N}.-])[\p{L}\p{N}.-]{1,253}(?::\d+)?\/)[^\s?#]*)[?#].*$/isu, '$1')
      // After a bare site name, drop only what's attached to it.
      .replace(/(?<![\p{L}\p{N}.-])([\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})+(?::\d+)?)[?#][^\s=]*=\S*/giu, '$1'),
  );
}

/** Gmail and others put your email address in the tab title. */
export function hideEmails(text: string): string {
  // Lengths are limited so that a very long address can't make this slow.
  return text
    .normalize('NFC')
    .replace(
      /[\p{L}\p{M}\p{N}._+'’&%-]{1,64}(?:@|%40)(?:(?:[\p{L}\p{M}\p{N}-]{1,63}\.){1,8}\p{L}[\p{L}\p{M}\p{N}-]{1,62}|localhost)/giu,
      '[email]',
    );
}

/** Undoes % codes, including ones that were encoded twice. */
function decode(text: string): string {
  let result = text;
  for (let round = 0; round < 3; round++) {
    try {
      const next = decodeURIComponent(result);
      if (next === result) break;
      result = next;
    } catch {
      break;
    }
  }
  return result;
}

function comparable(address: string): string {
  return decode(address)
    .normalize('NFC')
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '')
    .toLowerCase();
}

function isWebPage(url: URL): boolean {
  return url.protocol === 'https:' || url.protocol === 'http:';
}
