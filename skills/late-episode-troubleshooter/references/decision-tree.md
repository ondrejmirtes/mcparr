# Late item decision tree

```
Item didn't download
├── Has it aired / been released yet?
│   └── No  → Nothing to grab. Tell the user the air/release date.
├── Is the item monitored?
│   └── No  → Use *_set_monitoring to monitor it, then continue.
├── Are indexers + a download client configured and healthy? (*_health)
│   ├── No indexers       → interactive search will be empty. Report it.
│   └── No download client → grabs will fail. Report it.
├── Interactive search (*_search_releases)
│   ├── 0 releases        → Not available on indexers yet. Report; optionally retry later.
│   ├── Only rejected     → Show rejection reasons (e.g. wrong quality, too big). Do NOT grab.
│   └── ≥1 approved        → Pick best by seeders within acceptable quality, grab it.
└── After grab → verify in *_queue. If error/stalled, see queue-management skill.
```

## Notes
- "Already imported" or "Not wanted" rejections usually mean Sonarr/Radarr believes
  it already has the file or the quality is below cutoff — double-check `hasFile`
  before overriding.
- For an entire missing season, grabbing a single full-season pack (fullSeason: true)
  is often better than many single-episode releases.
