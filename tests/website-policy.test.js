import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDynamicRules, findBlockedDomain, MAX_DOMAINS, normalizeDomain } from "../src/core/rules.js";

const maxLabel = "a".repeat(63);
const maxDomain = [maxLabel, maxLabel, maxLabel, "b".repeat(61)].join(".");

const accepted = [
  ["bare domain", "example.com", "example.com"],
  ["pasted path without protocol", "example.com/watch", "example.com"],
  ["HTTP with port", "http://example.com:8080/", "example.com"],
  ["HTTPS with port", "https://example.com:8443/", "example.com"],
  ["pasted query and fragment", "https://example.com/watch?q=one#t=60", "example.com"],
  ["outer whitespace", "\t example.com \r\n", "example.com"],
  ["upper-case subdomain", "NEWS.Example.COM", "news.example.com"],
  ["trailing DNS dot", "example.com.", "example.com"],
  ["hyphen inside a label", "my-site.example", "my-site.example"],
  ["digit inside a label", "site2.example", "site2.example"],
  ["Unicode hostname", "bücher.de", "xn--bcher-kva.de"],
  ["encoded Unicode hostname", "https://b%C3%BCcher.de/", "xn--bcher-kva.de"],
  ["ASCII form of an internationalized domain", "XN--BCHER-KVA.DE", "xn--bcher-kva.de"],
  ["IPv4 URL", "http://127.0.0.1:3210/", "127.0.0.1"],
  ["63-character DNS label", `${maxLabel}.example`, `${maxLabel}.example`],
  ["253-character hostname", maxDomain, maxDomain],
];

for (const [name, input, expected] of accepted) {
  test(`website input accepts ${name}`, () => assert.equal(normalizeDomain(input), expected));
}

const rejected = [
  ["empty text", ""],
  ["whitespace-only text", " \t "],
  ["a number", 123],
  ["null", null],
  ["an object", { hostname: "example.com" }],
  ["a single-label hostname", "localhost"],
  ["a bare wildcard", "*"],
  ["a wildcard hostname", "*.example.com"],
  ["embedded spaces", "bad domain.com"],
  ["a leading hyphen", "-example.com"],
  ["a trailing hyphen", "example-.com"],
  ["an underscore in a label", "sub_domain.example.com"],
  ["an empty middle label", "example..com"],
  ["a 64-character label", `${maxLabel}a.example`],
  ["a 254-character hostname", `${maxDomain}b`],
  ["an out-of-range port", "https://example.com:65536/"],
  ["a URL with credentials", "https://name:password@example.com/"],
  ["an FTP URL", "ftp://example.com/"],
];

for (const [name, input] of rejected) {
  test(`website input rejects ${name}`, () => assert.throws(() => normalizeDomain(input), /website domain|valid domain/));
}

const domains = ["example.com", "news.example.org", "xn--bcher-kva.de", "127.0.0.1"];
const navigation = [
  ["the exact domain over HTTPS", "https://example.com/", "example.com"],
  ["the exact domain over HTTP", "http://example.com/", "example.com"],
  ["a WWW subdomain", "https://www.example.com/", "example.com"],
  ["a nested subdomain", "https://a.b.example.com/watch", "example.com"],
  ["a port change", "http://example.com:4444/", "example.com"],
  ["a query and fragment change", "https://example.com/?next=https://allowed.org#home", "example.com"],
  ["a capitalized hostname in a navigation", "HTTPS://EXAMPLE.CoM/", "example.com"],
  ["a root-domain trailing dot", "https://example.com./", "example.com"],
  ["a subdomain trailing dot", "https://www.example.com./", "example.com"],
  ["an explicitly blocked subdomain", "https://news.example.org/", "news.example.org"],
  ["a child of the explicitly blocked subdomain", "https://archive.news.example.org/", "news.example.org"],
  ["the parent of a subdomain-only block", "https://example.org/", undefined],
  ["a sibling of a subdomain-only block", "https://shop.example.org/", undefined],
  ["an unrelated prefix joined without a dot", "https://notexample.com/", undefined],
  ["an unrelated suffix joined with a dot", "https://example.com.attached.org/", undefined],
  ["a lookalike with a different top-level domain", "https://example.net/", undefined],
  ["a blocked name only in the path", "https://allowed.org/example.com/", undefined],
  ["a blocked name only in the query", "https://allowed.org/?target=example.com", undefined],
  ["a blocked name only in the fragment", "https://allowed.org/#example.com", undefined],
  ["a blocked name only in URL credentials", "https://example.com@allowed.org/", undefined],
  ["a real blocked hostname with URL credentials", "https://user@news.example.org/", "news.example.org"],
  ["an internationalized hostname", "https://bücher.de/", "xn--bcher-kva.de"],
  ["an internationalized hostname's subdomain", "https://www.xn--bcher-kva.de/", "xn--bcher-kva.de"],
  ["a loopback IP at a non-default port", "http://127.0.0.1:4000/", "127.0.0.1"],
  ["a different loopback IP", "http://127.0.0.2:4000/", undefined],
  ["an internal browser tab", "brave://newtab/", undefined],
  ["the extension's own countdown page", "chrome-extension://test/blocked/blocked.html?domain=example.com", undefined],
  ["a file URL containing a blocked name", "file:///example.com/index.html", undefined],
  ["a blob URL with a matching origin", "blob:https://example.com/token", undefined],
  ["a data URL containing a blocked name", "data:text/plain,example.com", undefined],
  ["an invalid URL string", "not a URL", undefined],
  ["an unavailable tab URL", undefined, undefined],
];

for (const [name, url, expected] of navigation) {
  test(`website tab check handles ${name}`, () => assert.equal(findBlockedDomain(url, domains), expected));
}

const extensionUrl = "chrome-extension://test/";

test("an empty active website list produces no browser network rules", () => {
  assert.deepEqual(buildDynamicRules([], "focus", extensionUrl), []);
});

test("browser rules can represent the full 500-domain limit without duplicate IDs", () => {
  const list = Array.from({ length: MAX_DOMAINS }, (_, index) => `site${index}.example`);
  const rules = buildDynamicRules(list, "focus", extensionUrl);
  assert.equal(rules.length, 500);
  assert.deepEqual(rules.map(rule => rule.id), list.map((_, index) => index + 1));
  assert.deepEqual(rules.map(rule => rule.condition.requestDomains[0]), list);
});

test("website rules for overlapping domains keep both parent and subdomain entries", () => {
  const rules = buildDynamicRules(["example.org", "news.example.org"], "focus", extensionUrl);
  assert.deepEqual(rules.map(rule => rule.condition.requestDomains), [["example.org"], ["news.example.org"]]);
});

test("all generated network rules apply only to top-level navigations", () => {
  const rules = buildDynamicRules(domains, "focus", extensionUrl);
  for (const rule of rules) assert.deepEqual(rule.condition.resourceTypes, ["main_frame"]);
});

test("the same domain gets the selected mode in the blocking screen URL", () => {
  for (const mode of ["focus", "personal"]) {
    const [rule] = buildDynamicRules(["example.com"], mode, extensionUrl);
    const url = new URL(rule.action.redirect.url);
    assert.equal(rule.action.type, "redirect");
    assert.equal(url.pathname, "/blocked/blocked.html");
    assert.equal(url.searchParams.get("mode"), mode);
    assert.equal(url.searchParams.get("domain"), "example.com");
  }
});

test("the browser rule and visible-tab paths agree on internationalized domains", () => {
  const domain = normalizeDomain("https://bücher.de/");
  const [rule] = buildDynamicRules([domain], "focus", extensionUrl);
  assert.equal(findBlockedDomain("https://www.bücher.de/", rule.condition.requestDomains), domain);
  assert.equal(new URL(rule.action.redirect.url).searchParams.get("domain"), domain);
});

test("fallback matching with no saved sites leaves a valid website available", () => {
  assert.equal(findBlockedDomain("https://example.com/", []), undefined);
});

test("generating network rules leaves the saved list intact", () => {
  const list = Object.freeze(["first.example", "second.example"]);
  buildDynamicRules(list, "focus", extensionUrl);
  assert.deepEqual(list, ["first.example", "second.example"]);
});
