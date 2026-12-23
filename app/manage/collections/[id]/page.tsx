import { Suspense } from "react";
import { CollectionDetailRoute } from "../components/CollectionDetailRoute";

export default function CollectionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><CollectionDetailRoute params={params} /></Suspense>;
}
