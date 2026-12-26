// Pi extension: `x_read` returns one public X/Twitter post from its link, without a login or an API key.
// The post ID goes to the third-party FxTwitter API (api.fxtwitter.com).

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fetchPost, formatPost, parsePostUrl } from "../src/x-post.ts";

// Plain JSON Schema: Pi accepts it as is, and the package stays free of runtime dependencies.
const parameters = {
  type: "object",
  properties: {
    url: { type: "string", description: "Link to the post, e.g. https://x.com/<handle>/status/<id>" },
  },
  required: ["url"],
  additionalProperties: false,
} as const;

export default function xReadExtension(pi: ExtensionAPI) {
  pi.registerTool({
    name: "x_read",
    label: "Read X post",
    description:
      "Read one public X (Twitter) post from its link: text, author, date, counts, quoted post and media links. Videos come with a thumbnail image link. Single posts only, no profiles, searches or reply threads.",
    promptSnippet: "Read an X/Twitter post from its link",
    promptGuidelines: ["Use x_read for x.com and twitter.com post links. Other fetch tools usually get a login page there."],
    parameters: parameters as never,
    async execute(_toolCallId: string, params: { url: string }, signal?: AbortSignal) {
      const post = await fetchPost(parsePostUrl(params.url), { signal });
      return { content: [{ type: "text" as const, text: formatPost(post) }], details: post };
    },
  });
}
