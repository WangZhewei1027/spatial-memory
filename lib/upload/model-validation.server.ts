import "server-only";
import { ContentError } from "@/lib/content-model/errors";

const MAX_INPUT_BYTES = 5 * 1024 * 1024;

/** Inspect the glTF envelope before giving bytes to a renderer. External URLs and
 * sibling files are unsupported: an uploaded asset must be self-contained. */
export function validateModel(buffer: Buffer): void {
  if (!buffer.length || buffer.length > MAX_INPUT_BYTES)
    throw new ContentError("VALIDATION_FAILED", "模型文件为空或超过 5 MiB 限制", undefined, 413);
  try {
    let json = buffer;
    let binaryLength = 0;
    if (buffer.subarray(0, 4).toString() === "glTF") {
      if (buffer.length < 20 || buffer.readUInt32LE(4) !== 2 || buffer.readUInt32LE(8) !== buffer.length || buffer.readUInt32LE(16) !== 0x4e4f534a)
        throw new Error("Invalid GLB header");
      const length = buffer.readUInt32LE(12);
      if (length > buffer.length - 20) throw new Error("Invalid JSON chunk");
      json = buffer.subarray(20, 20 + length);
      const offset = 20 + length;
      if (offset < buffer.length && buffer.readUInt32LE(offset + 4) === 0x004e4942) {
        binaryLength = buffer.readUInt32LE(offset);
        if (binaryLength > buffer.length - offset - 8) throw new Error("Truncated GLB binary");
      }
    }
    const document: unknown = JSON.parse(json.toString("utf8"));
    if (!document || typeof document !== "object" || Array.isArray(document)) throw new Error("Invalid glTF");
    const asset = (document as Record<string, unknown>).asset;
    if (!asset || typeof asset !== "object" || (asset as Record<string, unknown>).version !== "2.0") throw new Error("Only glTF 2.0 is supported");
    const gltf = document as Record<string, unknown>;
    const accessors = gltf.accessors;
    if (!Array.isArray(accessors) || !Array.isArray(gltf.meshes) || !gltf.meshes.some((mesh) =>
      Array.isArray(mesh?.primitives) && mesh.primitives.some((primitive: { attributes?: { POSITION?: number } }) => {
        const position = primitive?.attributes?.POSITION;
        return typeof position === "number" && accessors[position]?.type === "VEC3" && accessors[position].count > 0;
      })))
      throw new Error("Missing model geometry");
    // Meshopt may declare a placeholder fallback buffer without bytes.
    const meshopt = Array.isArray(gltf.extensionsRequired) && gltf.extensionsRequired.includes("EXT_meshopt_compression");
    if (!meshopt && Array.isArray(gltf.buffers) && gltf.buffers.some((item, i) => !item?.uri && (i !== 0 || !binaryLength || item.byteLength > binaryLength)))
      throw new Error("Missing model data");
    if (Array.isArray(gltf.nodes) && gltf.nodes.length > 10_000) throw new Error("Too many model nodes");
    if (Array.isArray(gltf.accessors)) {
      let elements = 0;
      for (const accessor of gltf.accessors) {
        const count: unknown = accessor?.count;
        if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > 2_000_000) throw new Error("Invalid geometry budget");
        elements += count;
      }
      if (elements > 10_000_000) throw new Error("Geometry budget exceeded");
    }
    if (Array.isArray(gltf.buffers) && gltf.buffers.some((buffer) => typeof buffer?.byteLength !== "number" || buffer.byteLength < 0 || buffer.byteLength > 128 * 1024 * 1024))
      throw new Error("Invalid buffer size");
    const pending: unknown[] = [document];
    while (pending.length) {
      const value = pending.pop();
      if (!value || typeof value !== "object") continue;
      for (const [key, child] of Object.entries(value)) {
        if (key === "uri" && (typeof child !== "string" || !/^data:(?:application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg|webp));base64,[A-Za-z0-9+/=\r\n]*$/i.test(child)))
          throw new ContentError("VALIDATION_FAILED", "模型引用了外部文件，请上传包含纹理和几何数据的 GLB 或自包含 glTF");
        if (child && typeof child === "object") pending.push(child);
      }
    }
  } catch (error) {
    if (error instanceof ContentError) throw error;
    throw new ContentError("VALIDATION_FAILED", "模型不是有效的 glTF 2.0 / GLB 文件");
  }
}
