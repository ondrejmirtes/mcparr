// Minimal subset of the Sonarr/Radarr v3 API resources that MCPArr consumes.
// Fields not listed here are simply ignored when present in responses.

export interface QualityProfile {
  id: number;
  name: string;
}

export interface RootFolder {
  id: number;
  path: string;
  accessible?: boolean;
  freeSpace?: number;
}

export interface QualityModel {
  quality?: { id?: number; name?: string };
}

/** Release returned by an interactive search (GET /release). Shared shape. */
export interface Release {
  guid: string;
  title: string;
  indexer?: string;
  indexerId: number;
  seeders?: number | null;
  leechers?: number | null;
  size?: number;
  quality?: QualityModel;
  ageHours?: number;
  age?: number;
  protocol?: "torrent" | "usenet";
  approved?: boolean;
  rejected?: boolean;
  rejections?: string[];
  customFormatScore?: number;
  releaseGroup?: string;
  downloadUrl?: string;
  magnetUrl?: string;
  fullSeason?: boolean;
  seasonNumber?: number;
}

export interface Paged<T> {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: T[];
}

export interface QueueItem {
  id: number;
  title?: string;
  status?: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  errorMessage?: string;
  size?: number;
  sizeleft?: number;
  timeleft?: string;
  estimatedCompletionTime?: string;
  indexer?: string;
  protocol?: string;
  downloadClient?: string;
  seriesId?: number;
  episodeId?: number;
  movieId?: number;
}

export interface DiskSpace {
  path: string;
  label?: string;
  freeSpace: number;
  totalSpace: number;
}

export interface HealthItem {
  source?: string;
  type: string; // ok | notice | warning | error
  message: string;
  wikiUrl?: string;
}

export interface SystemStatus {
  version: string;
  appName?: string;
  instanceName?: string;
  branch?: string;
  runtimeVersion?: string;
  startTime?: string;
}

export interface IndexerResource {
  id: number;
  name: string;
  enableRss?: boolean;
  enableInteractiveSearch?: boolean;
  enableAutomaticSearch?: boolean;
  protocol?: string;
}

export interface DownloadClientResource {
  id: number;
  name: string;
  enable?: boolean;
  protocol?: string;
}

// --- Sonarr ---

export interface SonarrSeason {
  seasonNumber: number;
  monitored: boolean;
  statistics?: { episodeFileCount?: number; episodeCount?: number; totalEpisodeCount?: number };
}

export interface SonarrSeries {
  id: number;
  title: string;
  sortTitle?: string;
  year?: number;
  tvdbId?: number;
  imdbId?: string;
  status?: string;
  monitored: boolean;
  qualityProfileId?: number;
  rootFolderPath?: string;
  path?: string;
  seasons?: SonarrSeason[];
  network?: string;
  overview?: string;
  statistics?: {
    episodeCount?: number;
    episodeFileCount?: number;
    totalEpisodeCount?: number;
    percentOfEpisodes?: number;
  };
  images?: Array<{ coverType: string; remoteUrl?: string }>;
}

export interface SonarrSeriesLookup extends Omit<SonarrSeries, "id" | "monitored"> {
  id?: number;
  monitored?: boolean;
}

export interface SonarrEpisode {
  id: number;
  seriesId: number;
  seasonNumber: number;
  episodeNumber: number;
  title?: string;
  airDate?: string;
  airDateUtc?: string;
  monitored: boolean;
  hasFile: boolean;
  series?: { title?: string };
}

// --- Radarr ---

export interface RadarrMovie {
  id: number;
  title: string;
  sortTitle?: string;
  year?: number;
  tmdbId?: number;
  imdbId?: string;
  status?: string; // tba | announced | inCinemas | released | deleted
  monitored: boolean;
  hasFile: boolean;
  qualityProfileId?: number;
  rootFolderPath?: string;
  path?: string;
  overview?: string;
  digitalRelease?: string;
  physicalRelease?: string;
  inCinemas?: string;
  runtime?: number;
  images?: Array<{ coverType: string; remoteUrl?: string }>;
}

export interface RadarrMovieLookup extends Omit<RadarrMovie, "id" | "monitored" | "hasFile"> {
  id?: number;
  monitored?: boolean;
  hasFile?: boolean;
}
