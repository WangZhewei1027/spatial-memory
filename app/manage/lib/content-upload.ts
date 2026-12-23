/**
 * Client adapter between original files and commands that accept upload
 * receipts. The browser extracts capture GPS; the upload endpoint compresses
 * images and transcodes audio before issuing receipts for the final bytes.
 *
 * Capture GPS goes into `payload.capture` as provenance only; a placement is
 * created solely from an explicit location the caller passes.
 */
import type {
  AssetFileType,
  AssetPayload,
  CaptureMetadata,
  ModelAnimationInfo,
  PayloadAttributes,
  ResourceInput,
  UploadReceiptDto,
} from "@/lib/content-model/contracts";
import { toast } from "sonner";
import i18n from "@/lib/i18n/config";
import type { LinkAssetData } from "@/lib/link-asset";
import { FILE_TYPE_CONFIGS, getEffectiveMaxSizeMB, validateFileSize } from "@/lib/upload/config";
import { FileUploadService } from "@/lib/upload/service";
import type { UploadStageListener } from "@/lib/upload/progress";
import type { UploadType } from "@/lib/upload/types";
import { uploadReceipt, type UploadScope } from "./content-api";

export interface PreparedFile {
  file: File;
  type: UploadType;
  capture?: CaptureMetadata;
  animations?: ModelAnimationInfo[];
}

/** Upload types that become asset content in the generic library. */
export const LIBRARY_UPLOAD_TYPES = ["model", "image", "video", "audio", "document", "anchor"] as const;
export type LibraryUploadType = (typeof LIBRARY_UPLOAD_TYPES)[number];

export function acceptFor(type: UploadType) {
  return FILE_TYPE_CONFIGS[type]?.accept;
}

/** Validate originals and inspect capture/animation metadata before upload. */
export async function prepareFile(file: File, type?: UploadType): Promise<PreparedFile> {
  if (type === "model") {
    if (!validateFileSize(file, getEffectiveMaxSizeMB("model"))) throw new Error(`> ${getEffectiveMaxSizeMB("model")} MB`);
    const [animations, compression] = await Promise.all([readModelAnimations(file), phoneUnsupportedCompression(file)]);
    if (compression.length) warnCompressedModel(file.name, compression);
    return { file, type: "model", animations };
  }
  const processed = await new FileUploadService().processFile(file, type);
  const gps = processed.gpsSource;
  const capture: CaptureMetadata | undefined = gps
    ? { latitude: gps.location.latitude, longitude: gps.location.longitude, altitude: gps.location.height, source: gps.type, captured_at: gps.timestamp }
    : undefined;
  return { file: processed.file, type: processed.type, capture };
}

/** Best-effort clip list for the asset payload; the server stays authoritative. */
export async function readModelAnimations(file: File): Promise<ModelAnimationInfo[] | undefined> {
  try {
    const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
      import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("three/examples/jsm/loaders/DRACOLoader.js"),
    ]);
    const loader = new GLTFLoader();
    const media = process.env.NEXT_PUBLIC_MEDIA_BASE_URL;
    if (media) loader.setDRACOLoader(new DRACOLoader().setDecoderPath(`${media.replace(/\/+$/, "")}/static/draco/gltf/`));
    const gltf = await loader.parseAsync(await file.arrayBuffer(), "");
    return gltf.animations.map((clip, index) => ({ index, name: clip.name, duration_seconds: clip.duration }));
  } catch {
    return undefined;
  }
}

/**
 * Compression that phones cannot decode. The desktop editor can, so such a model
 * looks fine while editing and then fails in AR. The check is the phone player's own.
 */
export async function phoneUnsupportedCompression(file: File): Promise<string[]> {
  try {
    // Loaded on demand, like the clip reader: pages that never upload a model skip Three.
    const { unpackGLTF, unsupportedCompression } = await import("@/packages/scene-player");
    return unsupportedCompression(unpackGLTF(await file.arrayBuffer()).json);
  } catch {
    return []; // An unreadable file is the server's to reject.
  }
}

/** The upload still goes ahead: the model works in the editor and in screenshots. */
function warnCompressedModel(name: string, compression: string[]) {
  const kinds = compression.map((item) => (item.includes("draco") ? "Draco" : "Meshopt")).join(" / ");
  const message = i18n.language.startsWith("zh")
    ? `「${name}」使用了 ${kinds} 压缩，手机上无法显示。请导出未压缩的 GLB 后重新上传。`
    : `"${name}" uses ${kinds} compression, which phones cannot display. Export an uncompressed GLB and upload it again.`;
  toast.warning(message, { id: `compressed-model:${name}`, duration: 15000 });
}

export function fileTypeOf(type: UploadType): AssetFileType {
  return type === "scene" ? "document" : type;
}

export function filePayload(prepared: PreparedFile): AssetPayload {
  const kind = fileTypeOf(prepared.type);
  const base = prepared.capture ? { capture: prepared.capture } : {};
  if (kind === "model") return { ...base, kind, ...(prepared.animations ? { animations: prepared.animations } : {}) };
  if (kind === "text" || kind === "link") throw new Error(`${kind} has no file payload`);
  return { ...base, kind } as AssetPayload;
}

export function textPayload(text: string, attributes?: PayloadAttributes, capture?: CaptureMetadata): AssetPayload {
  return { kind: "text", text, ...(attributes ? { attributes } : {}), ...(capture ? { capture } : {}) };
}

export function linkPayload(link: LinkAssetData, title?: string): AssetPayload {
  return { kind: "link", url: link.originalUrl, ...(title ? { title } : {}), preview: { preview_url: link.previewUrl, link_type: link.linkType } };
}

export interface UploadedAssetInput {
  payload: AssetPayload;
  resources: ResourceInput[];
  receipts: UploadReceiptDto[];
}

/**
 * Upload the original file and describe the server's result as asset content. Team
 * content passes only the organization; a collection is added solely for
 * upload-and-place on the map or onsite.
 */
export async function uploadAssetFiles(prepared: PreparedFile, scope: UploadScope, signal?: AbortSignal, onStage?: UploadStageListener): Promise<UploadedAssetInput> {
  const receipt = await uploadReceipt(prepared.file, { ...scope, type: prepared.type, purpose: "asset", signal, onStage });
  return { payload: filePayload(prepared), resources: [{ role: prepared.type === "anchor" ? "reference" : "primary", receiptId: receipt.id }], receipts: [receipt] };
}
