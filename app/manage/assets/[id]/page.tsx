import { Suspense } from "react";
import { AssetDetailRoute } from "../components/AssetDetailRoute";

export default function AssetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><AssetDetailRoute params={params} /></Suspense>;
}
