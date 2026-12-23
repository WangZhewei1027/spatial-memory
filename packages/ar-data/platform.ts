/**
 * What a host passes in. The package never touches a platform object itself:
 * the mini program wraps `wx`, the mobile web and the iOS app wrap the browser.
 */
export type ApiResponse<T> = { statusCode: number; data: T };

export interface RequestOptions {
  url: string;
  method: "GET" | "POST";
  headers?: Record<string, string>;
  /** An object is sent as JSON (or as the query of a GET); an ArrayBuffer is sent as it is. */
  data?: unknown;
  /** Milliseconds. */
  timeout?: number;
}

export interface PendingRequest<T> {
  /** Resolves for every answer of the server, whatever its status. Rejects when no answer arrived. */
  response: Promise<ApiResponse<T>>;
  abort(): void;
}

export type RequestFunction = <T = unknown>(options: RequestOptions) => PendingRequest<T>;

/** Small values kept on the device. Both calls may throw when storage is unavailable. */
export interface KeyValueStorage {
  get(key: string): any;
  set(key: string, value: unknown): void;
}

/** One reading of the device's position, WGS84. */
export interface LocationSample {
  latitude: number;
  longitude: number;
  accuracy: number;
  horizontalAccuracy: number;
}
