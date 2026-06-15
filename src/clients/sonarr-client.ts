import type { ServiceConfig } from "../config.js";
import { ArrClient } from "./arr-client.js";
import type {
  DiskSpace,
  DownloadClientResource,
  HealthItem,
  IndexerResource,
  Paged,
  QualityProfile,
  QueueItem,
  Release,
  RootFolder,
  SonarrEpisode,
  SonarrSeries,
  SonarrSeriesLookup,
  SystemStatus,
} from "./types.js";

export interface AddSeriesOptions {
  qualityProfileId: number;
  rootFolderPath: string;
  monitored: boolean;
  /** Sonarr monitor type for addOptions (e.g. "all", "future", "missing", "none"). */
  monitor: string;
  seasonFolder: boolean;
  searchForMissingEpisodes: boolean;
}

export class SonarrClient {
  private readonly http: ArrClient;

  constructor(service: ServiceConfig, timeoutMs?: number) {
    this.http = new ArrClient("Sonarr", service, timeoutMs);
  }

  get baseUrl(): string {
    return this.http.baseUrl;
  }

  getSeries(): Promise<SonarrSeries[]> {
    return this.http.get<SonarrSeries[]>("/series");
  }

  getSeriesById(id: number): Promise<SonarrSeries> {
    return this.http.get<SonarrSeries>(`/series/${id}`);
  }

  lookupSeries(term: string): Promise<SonarrSeriesLookup[]> {
    return this.http.get<SonarrSeriesLookup[]>("/series/lookup", { term });
  }

  getQualityProfiles(): Promise<QualityProfile[]> {
    return this.http.get<QualityProfile[]>("/qualityprofile");
  }

  getRootFolders(): Promise<RootFolder[]> {
    return this.http.get<RootFolder[]>("/rootfolder");
  }

  /** Adds a series. `lookup` is the object returned by lookupSeries() for the chosen show. */
  addSeries(lookup: SonarrSeriesLookup, opts: AddSeriesOptions): Promise<SonarrSeries> {
    const payload = {
      ...lookup,
      qualityProfileId: opts.qualityProfileId,
      rootFolderPath: opts.rootFolderPath,
      monitored: opts.monitored,
      seasonFolder: opts.seasonFolder,
      addOptions: {
        monitor: opts.monitor,
        searchForMissingEpisodes: opts.searchForMissingEpisodes,
        searchForCutoffUnmetEpisodes: false,
      },
    };
    return this.http.post<SonarrSeries>("/series", payload);
  }

  updateSeries(series: SonarrSeries): Promise<SonarrSeries> {
    return this.http.put<SonarrSeries>(`/series/${series.id}`, series);
  }

  deleteSeries(id: number, deleteFiles: boolean, addImportListExclusion: boolean): Promise<void> {
    return this.http.del(`/series/${id}`, { deleteFiles, addImportListExclusion });
  }

  getEpisodes(seriesId: number): Promise<SonarrEpisode[]> {
    return this.http.get<SonarrEpisode[]>("/episode", { seriesId });
  }

  getCalendar(start: string, end: string, includeSeries = true): Promise<SonarrEpisode[]> {
    return this.http.get<SonarrEpisode[]>("/calendar", {
      start,
      end,
      includeSeries,
      unmonitored: false,
    });
  }

  getMissing(pageSize = 50): Promise<Paged<SonarrEpisode>> {
    return this.http.get<Paged<SonarrEpisode>>("/wanted/missing", {
      page: 1,
      pageSize,
      sortKey: "airDateUtc",
      sortDirection: "descending",
      monitored: true,
      includeSeries: true,
    });
  }

  getCutoffUnmet(pageSize = 50): Promise<Paged<SonarrEpisode>> {
    return this.http.get<Paged<SonarrEpisode>>("/wanted/cutoff", {
      page: 1,
      pageSize,
      sortKey: "airDateUtc",
      sortDirection: "descending",
      monitored: true,
      includeSeries: true,
    });
  }

  /** Interactive search: releases available for an episode, unsorted. */
  getReleasesForEpisode(episodeId: number): Promise<Release[]> {
    return this.http.get<Release[]>("/release", { episodeId });
  }

  grabRelease(guid: string, indexerId: number): Promise<unknown> {
    return this.http.post("/release", { guid, indexerId });
  }

  getQueue(pageSize = 50): Promise<Paged<QueueItem>> {
    return this.http.get<Paged<QueueItem>>("/queue", {
      page: 1,
      pageSize,
      includeSeries: true,
      includeEpisode: true,
    });
  }

  removeQueueItem(id: number, removeFromClient: boolean, blocklist: boolean): Promise<void> {
    return this.http.del(`/queue/${id}`, { removeFromClient, blocklist });
  }

  getHealth(): Promise<HealthItem[]> {
    return this.http.get<HealthItem[]>("/health");
  }

  getDiskSpace(): Promise<DiskSpace[]> {
    return this.http.get<DiskSpace[]>("/diskspace");
  }

  getSystemStatus(): Promise<SystemStatus> {
    return this.http.get<SystemStatus>("/system/status");
  }

  getIndexers(): Promise<IndexerResource[]> {
    return this.http.get<IndexerResource[]>("/indexer");
  }

  getDownloadClients(): Promise<DownloadClientResource[]> {
    return this.http.get<DownloadClientResource[]>("/downloadclient");
  }
}
