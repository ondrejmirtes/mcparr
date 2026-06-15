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
  RadarrMovie,
  RadarrMovieLookup,
  Release,
  RootFolder,
  SystemStatus,
} from "./types.js";

export interface AddMovieOptions {
  qualityProfileId: number;
  rootFolderPath: string;
  monitored: boolean;
  /** Radarr monitor type for addOptions (e.g. "movieOnly", "movieAndCollection", "none"). */
  monitor: string;
  searchForMovie: boolean;
}

export class RadarrClient {
  private readonly http: ArrClient;

  constructor(service: ServiceConfig, timeoutMs?: number) {
    this.http = new ArrClient("Radarr", service, timeoutMs);
  }

  get baseUrl(): string {
    return this.http.baseUrl;
  }

  getMovies(): Promise<RadarrMovie[]> {
    return this.http.get<RadarrMovie[]>("/movie");
  }

  getMovieById(id: number): Promise<RadarrMovie> {
    return this.http.get<RadarrMovie>(`/movie/${id}`);
  }

  lookupMovie(term: string): Promise<RadarrMovieLookup[]> {
    return this.http.get<RadarrMovieLookup[]>("/movie/lookup", { term });
  }

  getQualityProfiles(): Promise<QualityProfile[]> {
    return this.http.get<QualityProfile[]>("/qualityprofile");
  }

  getRootFolders(): Promise<RootFolder[]> {
    return this.http.get<RootFolder[]>("/rootfolder");
  }

  /** Adds a movie. `lookup` is the object returned by lookupMovie() for the chosen movie. */
  addMovie(lookup: RadarrMovieLookup, opts: AddMovieOptions): Promise<RadarrMovie> {
    const payload = {
      ...lookup,
      qualityProfileId: opts.qualityProfileId,
      rootFolderPath: opts.rootFolderPath,
      monitored: opts.monitored,
      addOptions: {
        monitor: opts.monitor,
        searchForMovie: opts.searchForMovie,
      },
    };
    return this.http.post<RadarrMovie>("/movie", payload);
  }

  updateMovie(movie: RadarrMovie): Promise<RadarrMovie> {
    return this.http.put<RadarrMovie>(`/movie/${movie.id}`, movie);
  }

  deleteMovie(id: number, deleteFiles: boolean, addImportExclusion: boolean): Promise<void> {
    return this.http.del(`/movie/${id}`, { deleteFiles, addImportExclusion });
  }

  getCalendar(start: string, end: string): Promise<RadarrMovie[]> {
    return this.http.get<RadarrMovie[]>("/calendar", { start, end, unmonitored: false });
  }

  getCutoffUnmet(pageSize = 50): Promise<Paged<RadarrMovie>> {
    return this.http.get<Paged<RadarrMovie>>("/wanted/cutoff", {
      page: 1,
      pageSize,
      sortKey: "title",
      sortDirection: "ascending",
      monitored: true,
    });
  }

  /** Interactive search: releases available for a movie, unsorted. */
  getReleasesForMovie(movieId: number): Promise<Release[]> {
    return this.http.get<Release[]>("/release", { movieId });
  }

  grabRelease(guid: string, indexerId: number): Promise<unknown> {
    return this.http.post("/release", { guid, indexerId });
  }

  getQueue(pageSize = 50): Promise<Paged<QueueItem>> {
    return this.http.get<Paged<QueueItem>>("/queue", {
      page: 1,
      pageSize,
      includeMovie: true,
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
