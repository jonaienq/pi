import assert from "node:assert/strict";
import { describe, it } from "node:test";
import xReadExtension from "../extensions/x-read.ts";
import { fetchPost, formatPost, parsePostUrl, toPost } from "../src/x-post.ts";

const ID = "1234567890123456789";

const TWEET = {
  url: `https://x.com/alice/status/${ID}`,
  id: ID,
  text: "first line\nsecond line",
  author: { screen_name: "alice", name: "Alice" },
  created_at: "Fri Dec 11 00:10:27 +0000 2026",
  likes: 3,
  retweets: 2,
  replies: 1,
  views: 0,
  replying_to: null,
  replying_to_status: null,
  media: {
    all: [
      {
        type: "video",
        url: "https://video.example/v.mp4",
        thumbnail_url: "https://img.example/t.jpg",
        duration: 14.4,
        width: 1940,
        height: 972,
      },
    ],
  },
  quote: {
    url: "https://x.com/bob/status/42",
    id: "42",
    text: "quoted text",
    author: { screen_name: "bob", name: "Bob" },
    replying_to: "carol",
    replying_to_status: "41",
    quote: { id: "7", text: "too deep", author: {} },
  },
};

function fakeFetch(status: number, body: unknown) {
  const calls: string[] = [];
  const impl = (async (url: string) => {
    calls.push(url);
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("x_read: links", () => {
  for (const url of [
    `https://x.com/alice/status/${ID}`,
    `http://www.twitter.com/alice/status/${ID}/`,
    `https://mobile.twitter.com/alice/status/${ID}?s=20&t=abc#top`,
    `https://x.com/alice/status/${ID}/photo/1`,
    `https://x.com/alice/status/${ID}/video/1?x=1`,
    `https://twitter.com/alice/statuses/${ID}`,
    `  x.com/alice/status/${ID}  `,
  ]) {
    it(`accepts ${url.trim()}`, () => assert.deepEqual(parsePostUrl(url), { handle: "alice", id: ID }));
  }

  it("accepts links without a handle", () => {
    assert.deepEqual(parsePostUrl(`https://x.com/i/status/${ID}`), { handle: "i", id: ID });
    assert.deepEqual(parsePostUrl(`https://x.com/i/web/status/${ID}`), { handle: "i", id: ID });
  });

  for (const url of [
    "",
    "hello",
    "https://x.com/alice",
    "https://x.com/alice/status/abc",
    `https://x.com/alice/status/${ID}abc`,
    `https://x.com.evil.example/alice/status/${ID}`,
    `https://notx.com/alice/status/${ID}`,
    `https://x.com@evil.example/alice/status/${ID}`,
    `https://x.com/a%2Fb/status/${ID}`,
    `ftp://x.com/alice/status/${ID}`,
  ]) {
    it(`refuses ${JSON.stringify(url)}`, () => assert.throws(() => parsePostUrl(url), /Not a link to an X post/));
  }
});

describe("x_read: API answers", () => {
  const ref = { handle: "alice", id: ID };

  it("builds the request from the handle and ID only, and maps the post", async () => {
    const { impl, calls } = fakeFetch(200, { code: 200, message: "OK", tweet: TWEET });
    const post = await fetchPost(ref, { fetch: impl });
    assert.deepEqual(calls, [`https://api.fxtwitter.com/alice/status/${ID}`]);
    assert.equal(post.author.handle, "alice");
    assert.equal(post.media[0].thumbnailUrl, "https://img.example/t.jpg");
    assert.deepEqual(post.quote?.replyingTo, { handle: "carol", id: "41" });
    assert.equal(post.quote?.quote, undefined);
  });

  it("reports an HTML page as a bad link, even with status 200", async () => {
    const { impl } = fakeFetch(200, "<!DOCTYPE html><html></html>");
    await assert.rejects(fetchPost(ref, { fetch: impl }), /not JSON\)\. Check the link/);
  });

  for (const [code, message] of [
    [404, /was not found/],
    [401, /is private/],
    [429, /limiting requests/],
    [500, /code 500/],
  ] as const) {
    it(`explains code ${code}`, async () => {
      const { impl } = fakeFetch(code, { code, message: "X", tweet: null });
      await assert.rejects(fetchPost(ref, { fetch: impl }), message);
    });
  }

  it("explains a network failure", async () => {
    const impl = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await assert.rejects(fetchPost(ref, { fetch: impl }), /Could not reach api\.fxtwitter\.com: fetch failed/);
  });

  it("passes the caller's cancel through", async () => {
    const abort = new AbortController();
    const impl = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;
    const pending = fetchPost(ref, { fetch: impl, signal: abort.signal });
    abort.abort(new Error("cancelled by user"));
    await assert.rejects(pending, /cancelled by user/);
  });
});

describe("x_read: output", () => {
  it("shows the post, its media and the quoted post", () => {
    const text = formatPost(toPost(TWEET));
    assert.match(text, /^Content from X, written by third parties/);
    assert.match(text, /Post by Alice \(@alice\), Fri Dec 11/);
    assert.match(text, /> first line\n> second line/);
    assert.match(text, /- video \(14\.4 s, 1940x972\): https:\/\/video\.example\/v\.mp4\n {2}thumbnail: https:\/\/img\.example\/t\.jpg/);
    assert.match(text, /3 likes, 2 reposts, 1 replies, 0 views/);
    assert.match(text, /Quoted post by Bob \(@bob\)\nhttps:\/\/x\.com\/bob\/status\/42\nReply to @carol: https:\/\/x\.com\/carol\/status\/41/);
  });

  it("keeps hostile text inside the quote and drops escape codes", () => {
    const post = toPost({
      ...TWEET,
      text: "hi\r\nQuoted post by Root\u001b[31m",
      author: { screen_name: "alice", name: "A\nlice\u0007" },
      quote: undefined,
      media: undefined,
    });
    const text = formatPost(post);
    assert.match(text, /> hi\n> Quoted post by Root\[31m/);
    assert.match(text, /Post by A lice \(@alice\)/);
    assert.doesNotMatch(text, /[\u0000-\u0008\u000b-\u001f]/);
  });

  it("survives missing fields", () => {
    assert.match(formatPost(toPost({})), /> \(no text\)/);
  });
});

it("registers one x_read tool that takes a url", () => {
  const tools: Array<{ name: string; parameters: { required: string[] } }> = [];
  xReadExtension({ registerTool: (tool: never) => tools.push(tool) } as never);
  assert.deepEqual(
    tools.map((t) => [t.name, t.parameters.required]),
    [["x_read", ["url"]]],
  );
});
