import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, MirroredRepeatWrapping, NearestFilter, NearestMipmapLinearFilter, NearestMipmapNearestFilter, RepeatWrapping } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function resolveURI(uri, base) {
  if (/^(https?:|wxfile:|data:|file:)/.test(uri)) return uri;
  const remote = base.match(/^(https?:\/\/[^/]+)(\/.*)?$/);
  if (remote && uri.startsWith("/")) return remote[1] + uri;
  if (uri.startsWith("/")) return uri;
  const combined = base.slice(0, base.lastIndexOf("/") + 1) + uri;
  // Resolve ../ segments without relying on a browser URL global.
  const parts = combined.split("/"),
    output = [];
  for (const part of parts) {
    if (part === "..") output.pop();
    else if (part !== ".") output.push(part);
  }
  return output.join("/");
}
/**
 * Compression that phones cannot decode. The editor's desktop loader can, so a
 * model may look fine there and still fail in AR; hosts warn with this list.
 */
export function unsupportedCompression(json) {
  const required = Array.isArray(json?.extensionsRequired) ? json.extensionsRequired : [];
  return ['KHR_draco_mesh_compression', 'EXT_meshopt_compression'].filter(name => required.includes(name));
}

export function unpackGLTF(bytes) {
  const view = new DataView(bytes);
  if (bytes.byteLength >= 12 && view.getUint32(0, true) === 0x46546c67) {
    if (
      view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) > bytes.byteLength
    )
      throw new Error("无效 GLB");
    let json, binary;
    for (let offset = 12; offset + 8 <= bytes.byteLength; ) {
      const length = view.getUint32(offset, true),
        type = view.getUint32(offset + 4, true);
      if (offset + 8 + length > bytes.byteLength)
        throw new Error("GLB chunk 越界");
      const chunk = bytes.slice(offset + 8, offset + 8 + length);
      if (type === 0x4e4f534a)
        json = JSON.parse(
          new TextDecoder().decode(new Uint8Array(chunk)).replace(/\0+$/, ""),
        );
      if (type === 0x004e4942) binary = chunk;
      offset += 8 + length;
    }
    if (!json) throw new Error("GLB 缺少 JSON");
    return { json, binary };
  }
  return { json: JSON.parse(new TextDecoder().decode(new Uint8Array(bytes))) };
}
/**
 * Parses a glTF or GLB with resources the host reads: no global fetch, Blob or document.
 * `readBytes(uri)` resolves an ArrayBuffer; `loadTexture({ uri, buffer, mimeType })`
 * resolves a Three texture with a decoded image, from a file or from embedded bytes.
 */
export async function loadGLTF({ readBytes, loadTexture }, url) {
  const { json, binary } = unpackGLTF(await readBytes(url));
  for (const name of unsupportedCompression(json)) throw new Error(`模型使用 ${name}，请导出未压缩 GLB 后重试`);
  // Resolve all buffers once, including external .bin. Plugin serves bufferViews.
  const buffers = await Promise.all(
    (json.buffers || []).map((buffer, index) =>
      buffer.uri
        ? readBytes(resolveURI(buffer.uri, url))
        : index === 0 && binary
          ? Promise.resolve(binary)
          : Promise.reject(new Error("模型缺少 buffer")),
    ),
  );
  for (const texture of json.textures || []) {
    const extensions = texture.extensions || {};
    if (extensions.EXT_texture_webp)
      texture.source = extensions.EXT_texture_webp.source;
    if (extensions.KHR_texture_basisu && texture.source == null)
      throw new Error("模型仅包含 KTX2 纹理，请导出 PNG/JPEG/WebP 纹理");
    delete extensions.EXT_texture_webp;
    delete extensions.KHR_texture_basisu;
  }
  json.extensionsRequired = (json.extensionsRequired || []).filter(
    (name) => !["EXT_texture_webp", "KHR_texture_basisu"].includes(name),
  );
  const filter = {
    9728: NearestFilter,
    9729: LinearFilter,
    9984: NearestMipmapNearestFilter,
    9985: LinearMipmapNearestFilter,
    9986: NearestMipmapLinearFilter,
    9987: LinearMipmapLinearFilter,
  };
  const wrap = {
    33071: ClampToEdgeWrapping,
    33648: MirroredRepeatWrapping,
    10497: RepeatWrapping,
  };
  const ownedTextures = new Set();
  let failed = false;
  const getView = (index) => {
    const def = json.bufferViews[index],
      buffer = buffers[def.buffer],
      offset = def.byteOffset || 0;
    if (!buffer || offset + def.byteLength > buffer.byteLength)
      throw new Error("模型 bufferView 越界");
    return buffer.slice(offset, offset + def.byteLength);
  };
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: "PLATFORM_RESOURCES",
    loadBufferView(index) {
      return Promise.resolve(getView(index));
    },
    async loadTexture(index) {
      const def = json.textures[index],
        source = json.images[def.source];
      if (!source) throw new Error("模型纹理缺少图片来源");
      const texture =
        source.bufferView != null
          ? await loadTexture({ buffer: getView(source.bufferView), mimeType: source.mimeType })
          : await loadTexture({ uri: resolveURI(source.uri, url) });
      if (failed) {
        texture.dispose();
        throw new Error("模型加载已取消");
      }
      ownedTextures.add(texture);
      texture.flipY = false;
      // GLTFLoader sets SRGB only for color/emissive maps; normal/metallic stay linear.
      texture.colorSpace = "";
      const sampler = json.samplers?.[def.sampler] || {};
      texture.magFilter = filter[sampler.magFilter] || LinearFilter;
      texture.minFilter =
        filter[sampler.minFilter] || LinearMipmapLinearFilter;
      texture.wrapS = wrap[sampler.wrapS] || RepeatWrapping;
      texture.wrapT = wrap[sampler.wrapT] || RepeatWrapping;
      return texture;
    },
  }));
  try {
    return await new Promise((resolve, reject) =>
      loader.parse(JSON.stringify(json), "", resolve, reject),
    );
  } catch (error) {
    failed = true;
    ownedTextures.forEach((t) => t.dispose());
    throw error;
  }
}
