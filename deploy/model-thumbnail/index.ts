import { createThumbnailServer } from "./server";

createThumbnailServer(process.env.MODEL_THUMBNAIL_TOKEN ?? "").listen(9000, "0.0.0.0");
