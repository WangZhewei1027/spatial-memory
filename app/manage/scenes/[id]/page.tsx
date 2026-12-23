import { Suspense } from "react";
import { SceneEditorRoute } from "../components/SceneEditorRoute";

export default function ScenePage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense><SceneEditorRoute params={params} /></Suspense>;
}
