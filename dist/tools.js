// Tool definitions for the MCP server.
//
// Each entry is a JSON-schema'd input shape + an async handler that calls
// the v1 API. Scopes here are informational (the server enforces them);
// they're included so an agent inspecting the catalog knows which tools
// will hit write caps.
import { z } from "zod";
const FeedIdInput = z.object({
    feed_id: z.number().int().positive().describe("Numeric feed id"),
});
const WebhookIdInput = z.object({
    webhook_id: z.string().describe("Webhook subscriber UUID"),
});
export const TOOLS = [
    {
        name: "list_subscriptions",
        description: "Unified list of the user's feed follows and webhook subscriptions. Each item is tagged kind: 'follow' or 'webhook'.",
        scope: "read",
        inputSchema: z.object({}),
        handler: (_, c) => c.request("GET", "/api/v1/subscriptions"),
    },
    {
        name: "follow_feed",
        description: "Add a feed to the user's follow list. Idempotent. Counts against the subscription cap.",
        scope: "write",
        inputSchema: FeedIdInput,
        handler: (input, c) => c.request("POST", "/api/v1/follow", input),
    },
    {
        name: "unfollow_feed",
        description: "Remove a feed from the user's follow list.",
        scope: "write",
        inputSchema: FeedIdInput,
        handler: ({ feed_id }, c) => c.request("DELETE", `/api/v1/follow/${feed_id}`),
    },
    {
        name: "list_webhooks",
        description: "List all webhook subscriptions owned by the user.",
        scope: "read",
        inputSchema: z.object({}),
        handler: (_, c) => c.request("GET", "/api/v1/webhooks"),
    },
    {
        name: "create_webhook",
        description: "Create a webhook subscription. The response includes webhook_secret ONCE; the bot must persist it for HMAC validation. Counts against the subscription cap.",
        scope: "write",
        inputSchema: z.object({
            webhook_url: z.string().url(),
            subscriber_name: z.string().max(120).optional(),
            notes: z.string().max(500).optional(),
        }),
        handler: (input, c) => c.request("POST", "/api/v1/webhooks", input),
    },
    {
        name: "delete_webhook",
        description: "Delete a webhook subscription and all its feed attachments.",
        scope: "write",
        inputSchema: WebhookIdInput,
        handler: ({ webhook_id }, c) => c.request("DELETE", `/api/v1/webhooks/${webhook_id}`),
    },
    {
        name: "pause_webhook",
        description: "Pause deliveries for a webhook subscription. Existing attachments stay; the poller skips this subscriber until resumed.",
        scope: "write",
        inputSchema: WebhookIdInput,
        handler: ({ webhook_id }, c) => c.request("POST", `/api/v1/webhooks/${webhook_id}/pause`),
    },
    {
        name: "resume_webhook",
        description: "Resume deliveries for a paused webhook subscription.",
        scope: "write",
        inputSchema: WebhookIdInput,
        handler: ({ webhook_id }, c) => c.request("POST", `/api/v1/webhooks/${webhook_id}/resume`),
    },
    {
        name: "attach_feed_to_webhook",
        description: "Attach a feed to a webhook subscription so its new entries get delivered.",
        scope: "write",
        inputSchema: WebhookIdInput.merge(FeedIdInput),
        handler: ({ webhook_id, feed_id }, c) => c.request("POST", `/api/v1/webhooks/${webhook_id}/feeds`, {
            feed_id,
        }),
    },
    {
        name: "detach_feed_from_webhook",
        description: "Stop delivering a feed's entries to a webhook subscription.",
        scope: "write",
        inputSchema: WebhookIdInput.merge(FeedIdInput),
        handler: ({ webhook_id, feed_id }, c) => c.request("DELETE", `/api/v1/webhooks/${webhook_id}/feeds/${feed_id}`),
    },
    {
        name: "me",
        description: "Return the authenticated account's email, plan, and status. Use as a smoke test before other calls.",
        scope: "read",
        inputSchema: z.object({}),
        handler: (_, c) => c.request("GET", "/api/v1/me"),
    },
    // --- discovery (public reads, but the MCP still authenticates) -------
    {
        name: "search_feeds",
        description: "Search the feed catalog by keyword. Matches feed titles, urls, and hostnames. Returns up to 20 results with recency stats.",
        scope: "read",
        inputSchema: z.object({
            query: z.string().min(1).max(120),
        }),
        handler: ({ query }, c) => c.request("GET", `/api/v1/search-feeds/keyword/${encodeURIComponent(query)}`),
    },
    {
        name: "search_feeds_by_url",
        description: "Find feeds at a specific hostname or URL fragment. Use this when the user already knows the site (e.g. 'theverge.com') and wants its feeds.",
        scope: "read",
        inputSchema: z.object({
            url_or_host: z.string().min(1).max(200),
        }),
        handler: ({ url_or_host }, c) => c.request("GET", `/api/v1/search-feeds/url/${encodeURIComponent(url_or_host)}`),
    },
    {
        name: "get_host_metadata",
        description: "Get metadata (title, description, favicon, feed list) for a host domain.",
        scope: "read",
        inputSchema: z.object({
            host: z.string().min(1).max(200),
        }),
        handler: ({ host }, c) => c.request("GET", `/api/v1/host/${encodeURIComponent(host)}/metadata`),
    },
    {
        name: "get_site_record",
        description: "Who is behind a site, as far as FeedBagel can tell: history before 2022 under the same name, named and long-time writers, links and lists. Evidence in the site's favour only, apart from unverified_writers (writers whose bylines look invented, empty otherwise); person_led is true or null (null covers sites we couldn't place). originals counts stories where the site had the likely original, with up to five recent ones. 404 when the site hasn't been checked.",
        scope: "read",
        inputSchema: z.object({
            host: z.string().min(1).max(200).describe("Host domain, e.g. kottke.org"),
        }),
        handler: ({ host }, c) => c.request("GET", `/api/v1/host/${encodeURIComponent(host)}/record`),
    },
    {
        name: "list_long_time_writers",
        description: "People with a long publishing record in FeedBagel's feeds (25+ articles under their own name, in 6+ months over a year or more, still writing), longest record first.",
        scope: "read",
        inputSchema: z.object({
            featured: z.boolean().default(false).describe("Only the writers featured on /authors"),
            page: z.number().int().min(1).default(1),
            per_page: z.number().int().min(1).max(100).default(50),
        }),
        handler: ({ featured, page, per_page }, c) => {
            const qs = new URLSearchParams({
                featured: featured ? "1" : "0",
                page: String(page),
                per_page: String(per_page),
            }).toString();
            return c.request("GET", `/api/v1/writers?${qs}`);
        },
    },
    {
        name: "list_unverified_writers",
        description: "Writers whose bylines look invented (shared surnames or bio sentences, templated bios, generated-looking photos, author pages that link nowhere else), sorted by site then name. Found automatically, so some will be wrong; reasons are the site's signals. Names and profile links only. Disputes go to https://feedbagel.com/help/feedback.",
        scope: "read",
        inputSchema: z.object({
            page: z.number().int().min(1).default(1),
            per_page: z.number().int().min(1).max(100).default(50),
        }),
        handler: ({ page, per_page }, c) => {
            const qs = new URLSearchParams({
                page: String(page),
                per_page: String(per_page),
            }).toString();
            return c.request("GET", `/api/v1/writers/unverified?${qs}`);
        },
    },
    {
        name: "get_writer_record",
        description: "One writer's publishing record, with every month they published in. The slug is the one in their FeedBagel author page URL (/author/<slug>).",
        scope: "read",
        inputSchema: z.object({
            slug: z.string().min(1).max(200),
        }),
        handler: ({ slug }, c) => c.request("GET", `/api/v1/writer/${encodeURIComponent(slug)}`),
    },
    {
        name: "list_entries",
        description: "List recent entries across all feeds, paginated. Use sort_by='published' (default) for newest first.",
        scope: "read",
        inputSchema: z.object({
            page: z.number().int().positive().default(1),
            per_page: z.number().int().min(1).max(100).default(20),
            sort_by: z.enum(["published", "created"]).default("published"),
            sort_order: z.enum(["asc", "desc"]).default("desc"),
        }),
        handler: (input, c) => {
            const qs = new URLSearchParams({
                page: String(input.page),
                per_page: String(input.per_page),
                sort_by: input.sort_by,
                sort_order: input.sort_order,
            }).toString();
            return c.request("GET", `/api/v1/entries?${qs}`);
        },
    },
    {
        name: "list_igaming_news",
        description: "List slots, casino and gambling industry news, newest first. These entries are kept out of list_entries and search, so this is the only way to reach them. Use topic='slots' for slot releases, studios and jackpots; topic='all' for the whole section. Needs a Pro plan.",
        scope: "read",
        inputSchema: z.object({
            topic: z.enum(["all", "slots"]).default("all"),
            query: z.string().max(200).optional().describe("Keyword search inside the section"),
            days: z.number().int().min(1).max(365).default(30).describe("How far back to look"),
            page: z.number().int().min(1).default(1),
            per_page: z.number().int().min(1).max(100).default(20),
        }),
        handler: ({ query, ...rest }, c) => {
            const qs = new URLSearchParams(Object.entries(rest).map(([k, v]) => [k, String(v)]));
            if (query)
                qs.set("q", query);
            return c.request("GET", `/api/v1/sections/igaming/entries?${qs}`);
        },
    },
    {
        name: "get_entry",
        description: "Fetch a single entry by numeric id.",
        scope: "read",
        inputSchema: z.object({
            entry_id: z.number().int().positive(),
        }),
        handler: ({ entry_id }, c) => c.request("GET", `/api/v1/entry/${entry_id}`),
    },
    {
        name: "find_original",
        description: "The likely original article behind an entry's story: where it was first published, which other sites link to it, and whether this entry does. The original may be a page FeedBagel doesn't carry (in_feedbagel false). Returns origin: null when there's no confident answer; probability is never above 0.95.",
        scope: "read",
        inputSchema: z.object({
            entry_id: z.number().int().positive(),
        }),
        handler: ({ entry_id }, c) => c.request("GET", `/api/v1/entry/${entry_id}/origin`),
    },
    {
        name: "get_entry_by_slug",
        description: "Fetch a single entry by its URL slug (matches /post/<slug> on the site).",
        scope: "read",
        inputSchema: z.object({
            slug: z.string().min(1).max(300),
        }),
        handler: ({ slug }, c) => c.request("GET", `/api/v1/entry/slug/${encodeURIComponent(slug)}`),
    },
];
//# sourceMappingURL=tools.js.map