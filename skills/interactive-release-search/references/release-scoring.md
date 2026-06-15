# Release scoring details

Each release from `*_search_releases` is projected to these fields:

| Field | Meaning | How to use |
|---|---|---|
| `seeders` / `leechers` | Torrent peers (null for usenet) | Higher seeders = faster/safer. null = usenet, judge on other fields. |
| `quality` | Resolution/source name | Must match what the user/profile expects. |
| `sizeGB` | File size | Sanity-check against quality. Too small = fake; too big = disk risk. |
| `ageHours` | How long since published | Brand-new releases may have few seeders yet. |
| `protocol` | torrent or usenet | Usenet needs a usenet download client + indexer. |
| `rejected` + `rejections` | Whether Sonarr/Radarr would reject it and why | If true, do not grab. |
| `customFormatScore` | Score from the user's custom formats | Higher reflects user preferences. |
| `releaseGroup` | The scene/p2p group | Some users trust specific groups. |
| `guid` + `indexerId` | Identifiers | Required by `*_grab_release`. |

## A reasonable default ranking
Within releases that are **not rejected** and at an **acceptable quality**:
1. Eliminate releases with `seeders === 0` unless nothing else exists.
2. Sort by `customFormatScore` desc, then `seeders` desc.
3. Break ties by smaller `sizeGB` (faster, less disk) at equal quality.

This mirrors how Sonarr/Radarr's own decision engine weighs things, while keeping the
human-friendly "lots of seeders" heuristic the user expects.
