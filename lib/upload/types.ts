/**
 * 上传相关的类型定义
 */

export interface LocationData {
  longitude: number;
  latitude: number;
  height: number;
}

export interface GPSSource {
  type: "exif" | "user_click" | "device_gps";
  location: LocationData;
  timestamp?: string;
}

export type UploadType =
  | "image"
  | "video"
  | "audio"
  | "document"
  | "link"
  | "text"
  | "anchor"
  | "model"
  | "scene";

/** 全部上传类型（服务端校验用；本模块无浏览器依赖，路由可安全导入） */
export const ALL_UPLOAD_TYPES: UploadType[] = [
  "image",
  "video",
  "audio",
  "document",
  "link",
  "text",
  "anchor",
  "model",
  "scene",
];

/**
 * organization.allowed_file_types 为 null 时生效的兜底集合。
 * 注意：不含 document / model / scene —— 这些类型需要组织显式开启。
 * 新组织的默认集合以 app_config.default_allowed_file_types 为准
 * （super-admin 系统设置可改），此常量仅兜历史 null 数据和配置缺失。
 */
export const DEFAULT_UPLOAD_TYPES: UploadType[] = [
  "image",
  "video",
  "audio",
  "link",
  "text",
  "anchor",
];

export interface UploadFile {
  file: File;
  type: UploadType;
  gpsSource?: GPSSource;
}

export interface FileTypeConfig {
  type: UploadType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  accept: string;
  maxSize?: number; // Original file size, in MiB
  extractMetadata?: (file: File) => Promise<{
    gps: { latitude: number; longitude: number; altitude?: number } | null;
  }>;
}
