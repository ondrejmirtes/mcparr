// Minimal Torznab indexer mock for MCPArr E2E tests.
// It advertises q-based search so Sonarr/Radarr send the title in `q`, then returns
// a fixed set of releases with controllable, intentionally-unsorted seeders so the
// MCP layer's "sort by seeders desc" can be asserted.
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 9117);

// seeders deliberately out of order: the MCP layer must sort these to [300, 120, 12].
const TV_RELEASES = [
  { id: "tv-mid", seeders: 120, peers: 130, q: "WEB-DL", res: "1080p", size: 1_500_000_000 },
  { id: "tv-low", seeders: 12, peers: 14, q: "WEBRip", res: "720p", size: 900_000_000 },
  { id: "tv-top", seeders: 300, peers: 320, q: "WEB-DL", res: "2160p", size: 6_000_000_000 },
];
const MOVIE_RELEASES = [
  { id: "mv-mid", seeders: 80, peers: 90, q: "BluRay", res: "1080p", size: 8_000_000_000 },
  { id: "mv-low", seeders: 5, peers: 6, q: "WEBRip", res: "720p", size: 2_000_000_000 },
  { id: "mv-top", seeders: 220, peers: 240, q: "BluRay", res: "2160p", size: 40_000_000_000 },
];

const xmlEscape = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function caps() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<caps>
  <server title="MCPArr Mock Indexer"/>
  <limits max="100" default="50"/>
  <searching>
    <search available="yes" supportedParams="q"/>
    <tv-search available="yes" supportedParams="q,season,ep"/>
    <movie-search available="yes" supportedParams="q,imdbid"/>
  </searching>
  <categories>
    <category id="5000" name="TV"/>
    <category id="2000" name="Movies"/>
  </categories>
</caps>`;
}

function item(rel, title, category) {
  const url = `http://${process.env.PUBLIC_HOST ?? "mock-indexer"}:${PORT}/dl/${rel.id}.torrent`;
  return `  <item>
    <title>${xmlEscape(title)}</title>
    <guid isPermaLink="false">${rel.id}</guid>
    <link>${url}</link>
    <comments>${url}</comments>
    <pubDate>Mon, 01 Jun 2026 12:00:00 +0000</pubDate>
    <size>${rel.size}</size>
    <description></description>
    <enclosure url="${url}" length="${rel.size}" type="application/x-bittorrent"/>
    <torznab:attr name="category" value="${category}"/>
    <torznab:attr name="seeders" value="${rel.seeders}"/>
    <torznab:attr name="peers" value="${rel.peers}"/>
    <torznab:attr name="size" value="${rel.size}"/>
    <torznab:attr name="downloadvolumefactor" value="1"/>
    <torznab:attr name="uploadvolumefactor" value="1"/>
  </item>`;
}

function feed(items) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:torznab="http://torznab.com/schemas/2015/feed">
<channel>
  <atom:link rel="self" type="application/rss+xml"/>
  <title>MCPArr Mock Indexer</title>
${items.join("\n")}
</channel>
</rss>`;
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const t = url.searchParams.get("t");
  const q = url.searchParams.get("q") ?? "Test";
  const season = url.searchParams.get("season");
  const ep = url.searchParams.get("ep");
  const cat = url.searchParams.get("cat") ?? "";

  if (url.pathname.startsWith("/dl/")) {
    // A dummy torrent payload; never actually downloaded in the layered test scope.
    res.writeHead(200, { "content-type": "application/x-bittorrent" });
    res.end("d8:announce0:e");
    return;
  }

  if (t === "caps") {
    res.writeHead(200, { "content-type": "application/xml" });
    res.end(caps());
    return;
  }

  // Decide TV vs movie from the requested mode / categories.
  const isMovie = t === "movie" || t === "movie-search" || cat.includes("2000");
  let items;
  if (isMovie) {
    items = MOVIE_RELEASES.map((r) => item(r, `${q} ${r.res} ${r.q} x264-MOCK`, 2000));
  } else {
    const tag =
      season && ep ? ` S${String(season).padStart(2, "0")}E${String(ep).padStart(2, "0")}` : "";
    items = TV_RELEASES.map((r) => item(r, `${q}${tag} ${r.res} ${r.q} x264-MOCK`, 5000));
  }
  res.writeHead(200, { "content-type": "application/rss+xml" });
  res.end(feed(items));
});

server.listen(PORT, "0.0.0.0", () => {
  process.stdout.write(`mock-indexer listening on ${PORT}\n`);
});
