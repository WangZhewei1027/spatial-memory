import { Suspense } from "react";
import { VpsAlignRoute } from "../../components/vps/VpsAlignRoute";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense><VpsAlignRoute key={id} mapId={id} /></Suspense>;
}
